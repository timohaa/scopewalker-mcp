import { rm, writeFile, realpath, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { LineCountsResult } from "../types/index.js";
import { registerLineCountsTool } from "./lineCounts.js";

let testDir: string;
const handler = getToolHandler(registerLineCountsTool, "get_line_counts");

beforeAll(async () => {
  const tempPath = await mkdtemp(join(tmpdir(), "scopewalker-lines-test-"));
  testDir = await realpath(tempPath);

  await writeFile(
    join(testDir, "main.ts"),
    `// Comment line
export function main() {
  const x = 1;
  const y = 2;
  return x + y;
}

// Another comment
`
  );

  await writeFile(
    join(testDir, "helper.ts"),
    `export const helper = () => {
  return 42;
};
`
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("sorting and totals", () => {
  it("returns flattened file counts sorted by total lines", async () => {
    const response = await handler({ path: testDir });
    expect(response.isError).toBeUndefined();

    const result = parseContent(response) as LineCountsResult;
    expect(result.files.map((f) => f.path)).toEqual(["main.ts", "helper.ts"]);
    expect(result.files[0]?.lines).toEqual({ total: 8, code: 5, comment: 2, blank: 1 });
    expect(result.files[1]?.lines).toEqual({ total: 3, code: 3, comment: 0, blank: 0 });
    expect(result.summary.total_lines).toBe(11);
    expect(result.summary.total_files).toBe(2);
  });

  it.each([
    ["lines_desc", ["large.ts", "alpha.ts", "small.ts"]],
    ["lines_asc", ["small.ts", "alpha.ts", "large.ts"]],
    ["name", ["alpha.ts", "large.ts", "small.ts"]],
  ] as const)("sorts files by %s", async (sortBy, expected) => {
    // alpha.ts (2 lines) sits between small.ts (1) and large.ts (3) so each sort order is distinct.
    const dir = await realpath(
      await scratchFiles({
        "small.ts": "export const s = 1;\n",
        "alpha.ts": "export const a = 1;\nexport const b = 2;\n",
        "large.ts": "export const x = 1;\nexport const y = 2;\nexport const z = 3;\n",
      })
    );
    const response = await handler({ path: dir, sort_by: sortBy });
    const result = parseContent(response) as LineCountsResult;
    expect(result.files.map((f) => f.path)).toEqual(expected);
  });
});

describe("errors and filtering", () => {
  it("surfaces TOOL_NOT_AVAILABLE when the tokei binary is not on PATH", async () => {
    vi.stubEnv("PATH", "");

    const response = await handler({ path: testDir });
    expect(response.isError).toBe(true);

    const errorPayload = parseContent(response) as { error: { code: string; message: string } };
    expect(errorPayload.error.code).toBe("TOOL_NOT_AVAILABLE");
    expect(errorPayload.error.message).toContain("tokei is not installed");
  });

  it("returns error for nonexistent path", async () => {
    const response = await handler({ path: "/nonexistent/path/12345" });
    expect(response.isError).toBe(true);

    const errorPayload = parseContent(response) as { error: { code: string } };
    expect(errorPayload.error.code).toBe("PATH_NOT_FOUND");
  });

  it.each([
    ["helper", "helper.ts"],
    // The keyword match is case-insensitive.
    ["MAIN", "main.ts"],
  ])("filters files by grep keyword %s", async (grep, expected) => {
    const response = await handler({ path: testDir, grep });
    const result = parseContent(response) as LineCountsResult;
    expect(result.files.map((f) => f.path)).toEqual([expected]);
  });

  it("counts hidden files only when include_hidden is set", async () => {
    const dir = await realpath(
      await scratchFiles({
        ".hidden.ts": "export const a = 1;\n",
        "visible.ts": "export const b = 1;\n",
      })
    );

    const hidden = parseContent(
      await handler({ path: dir, include_hidden: true, sort_by: "name" })
    ) as LineCountsResult;
    const visible = parseContent(await handler({ path: dir })) as LineCountsResult;

    expect(hidden.files.map((f) => f.path)).toEqual([".hidden.ts", "visible.ts"]);
    expect(visible.files.map((f) => f.path)).toEqual(["visible.ts"]);
  });
});
