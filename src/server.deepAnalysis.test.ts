import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createServer } from "./server.js";

const client = new Client({ name: "deep-analysis", version: "1" });
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "scopewalker-depth-"));
  await writeFile(
    join(dir, "deep.ts"),
    [
      "function choose(value: unknown) {",
      "  return " + "(".repeat(10000),
      "    // TODO: choose a value",
      '    (() => value ? require("x") : value as unknown as number)()',
      "  " + ")".repeat(10000) + ";",
      "}",
    ].join("\n")
  );
  await writeFile(join(dir, "small.ts"), "function small() { return 1; } // TODO: simplify");
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(local), createServer().connect(remote)]);
  await client.listTools();
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

it("counts comments inside deep expressions in function line totals", async () => {
  const result = await client.callTool({
    name: "get_functions",
    arguments: { path: dir, detail: "lines" },
  });
  expect(result.structuredContent).toMatchObject({
    files: [
      {
        path: "deep.ts",
        functions: [
          {
            name: "choose",
            start_line: 1,
            end_line: 6,
            lines: { total: 6, code: 5, comment: 1, blank: 0 },
          },
        ],
      },
      { path: "small.ts" },
    ],
  });
});

it("retains comment and cast findings from both files", async () => {
  const result = await client.callTool({ name: "get_code_smells", arguments: { path: dir } });
  expect(result.structuredContent).toMatchObject({
    files: [
      {
        path: "deep.ts",
        smells: [
          { line: 3, type: "todo" },
          { line: 4, type: "unsafe_cast" },
        ],
      },
      { path: "small.ts", smells: [{ line: 1, type: "todo" }] },
    ],
    summary: { total_files_scanned: 2, total_smells: 3 },
  });
});

it("scores the whole function and includes both files in the summary", async () => {
  const result = await client.callTool({
    name: "get_complexity_metrics",
    arguments: { path: dir },
  });
  expect(result.structuredContent).toMatchObject({
    files: [
      {
        path: "deep.ts",
        metrics: {
          dependency_count: 1,
          function_count: 1,
          cognitive_complexity: 1,
          max_cyclomatic_complexity: 2,
          max_nesting_depth: 1,
          avg_nesting_depth: 1,
        },
      },
      { path: "small.ts" },
    ],
    summary: { files_analyzed: 2 },
  });
});
