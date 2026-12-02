import { writeFile, copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createServer } from "./server.js";
import { checkThresholdsResultSchema, lineCountsResultSchema } from "./types/index.js";

let client: Client;
let tempDir: string;
let root: string;
const retained = [join("other", "src", "tools", "keep.go"), join("src", "-entry.go")];

beforeAll(async () => {
  tempDir = await realpath(await mkdtemp(join(tmpdir(), "scopewalker-scan-root-")));
  root = join(tempDir, "build", "repo");
  for (const name of [...retained, "src/tools/drop.go", "vendor/generated.go"]) {
    const file = join(root, name);
    await mkdir(dirname(file), { recursive: true });
    await copyFile(join(import.meta.dirname, "__fixtures__/sample.go"), file);
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "scan-root-test", version: "0.0.0" });
  await Promise.all([createServer().connect(serverTransport), client.connect(clientTransport)]);
});

afterAll(async () => {
  await client.close();
  await rm(tempDir, { recursive: true, force: true });
});

it("counts files using scan-relative ignore patterns beneath a build directory", async () => {
  const result = await client.callTool({
    name: "get_line_counts",
    arguments: { path: root, ignore_patterns: ["/src/tools"], sort_by: "name" },
  });
  const counts = lineCountsResultSchema.parse(result.structuredContent);
  expect(counts.summary.total_files).toBe(2);
  expect(counts.files.map((file) => file.path)).toEqual(retained);
});

it("reports file and function violations for the same retained paths", async () => {
  const result = await client.callTool({
    name: "check_thresholds",
    arguments: {
      path: root,
      ignore_patterns: ["/src/tools"],
      max_file_lines: 1,
      max_function_lines: 1,
    },
  });
  const thresholds = checkThresholdsResultSchema.parse(result.structuredContent);
  expect(thresholds.summary.files_checked).toBe(2);
  expect(thresholds.violations.oversized_files.map((file) => file.path).sort()).toEqual(retained);
  expect(new Set(thresholds.violations.oversized_functions.map((fn) => fn.path))).toEqual(
    new Set(retained)
  );
});

it("counts only the requested file when its basename starts with a dash", async () => {
  const path = join(root, "src", "-entry.go");
  const result = await client.callTool({ name: "get_line_counts", arguments: { path } });
  const counts = lineCountsResultSchema.parse(result.structuredContent);
  expect(counts.is_directory).toBe(false);
  expect(counts.files.map((file) => file.path)).toEqual([path]);
});

it("counts embedded lines through both MCP tools", async () => {
  const path = join(tempDir, "embedded.md");
  await writeFile(
    path,
    ["Title", "", "```html", "<script>", "const x = 1;", "</script>", "```", ""].join("\n")
  );
  const lines = await client.callTool({ name: "get_line_counts", arguments: { path } });
  const counts = lineCountsResultSchema.parse(lines.structuredContent);
  expect(counts.files).toEqual([{ path, lines: { total: 7, blank: 1, comment: 3, code: 3 } }]);
  const sizes = await client.callTool({
    name: "check_thresholds",
    arguments: { path, max_file_lines: 6 },
  });
  expect(
    checkThresholdsResultSchema.parse(sizes.structuredContent).violations.oversized_files
  ).toEqual([{ path, lines: 7, exceeds_by: 1 }]);
});

it("applies depth and exact suffixes to file and function scans", async () => {
  const path = join(tempDir, "modules");
  await mkdir(join(path, "sub", "deep"), { recursive: true });
  for (const name of ["entry.mts", "sibling.ts", "sub/mod.cts", "sub/deep/leaf.mts"]) {
    await writeFile(join(path, name), "export function example() {\n  return 42;\n}\n");
  }
  for (const [max_depth, names] of [
    [1, ["entry.mts"]],
    [2, ["entry.mts", "sub/mod.cts"]],
    [undefined, ["entry.mts", "sub/deep/leaf.mts", "sub/mod.cts"]],
  ] as const) {
    const result = await client.callTool({
      name: "check_thresholds",
      arguments: {
        path,
        max_depth,
        extensions: [".MTS", "cts"],
        max_file_lines: 1,
        max_function_lines: 1,
      },
    });
    const report = checkThresholdsResultSchema.parse(result.structuredContent);
    expect(report.violations.oversized_files.map((f) => f.path).sort()).toEqual(names);
    expect(report.violations.oversized_functions.map((f) => f.path).sort()).toEqual(names);
    expect(report.summary).toMatchObject({
      files_checked: names.length,
      functions_checked: names.length,
      scan_complete: true,
    });
  }
  const limited = await client.callTool({
    name: "check_thresholds",
    arguments: { path, max_depth: 2, extensions: ["mts", "cts"], max_files: 1 },
  });
  expect(checkThresholdsResultSchema.parse(limited.structuredContent).summary).toMatchObject({
    files_checked: 2,
    functions_checked: 1,
    files_skipped: 1,
    scan_complete: false,
  });
  const mismatch = await client.callTool({
    name: "check_thresholds",
    arguments: { path: join(path, "entry.mts"), extensions: ["cts"] },
  });
  expect(checkThresholdsResultSchema.parse(mismatch.structuredContent).summary).toMatchObject({
    files_checked: 0,
    functions_checked: 0,
  });
});

it("rejects an empty scan path during input validation", async () => {
  const result = await client.callTool({ name: "get_line_counts", arguments: { path: "" } });
  expect(result.isError).toBe(true);
  expect(result.content).toHaveLength(1);
  expect(JSON.stringify(result.content)).toMatch(/invalid arguments|validation error/i);
});
