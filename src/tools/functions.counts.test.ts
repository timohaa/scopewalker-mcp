import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { FunctionCountsResult } from "../types/index.js";
import { registerFunctionsTool } from "./functions.js";

let testDir: string;
const handler = getToolHandler(registerFunctionsTool, "get_functions");

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-func-test-"));

  await writeFile(
    join(testDir, "utils.ts"),
    `export function add(a: number, b: number): number {
  return a + b;
}

export function subtract(a: number, b: number): number {
  return a - b;
}

export class Calculator {
  multiply(a: number, b: number): number {
    return a * b;
  }
}
`
  );

  await writeFile(join(testDir, "README.md"), "# Test");

  // File with no functions - only types and exports
  await writeFile(
    join(testDir, "types.ts"),
    `export interface User {
  name: string;
  age: number;
}

export type Status = "active" | "inactive";

export const DEFAULT_VALUE = 42;
`
  );
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("counting behavior", () => {
  it("returns function counts with language metadata", async () => {
    const response = await handler({ path: testDir, sort_by: "name" });
    const result = parseContent(response) as FunctionCountsResult;

    const tsFile = result.files.find((file) => file.path.endsWith("utils.ts"));

    expect(tsFile?.language).toBe("typescript");
    expect(tsFile?.function_count).toBe(3);
    expect(tsFile?.functions.map((fn) => fn.name)).toEqual(["add", "subtract", "multiply"]);

    // Unsupported files like .md are skipped entirely to avoid response bloat
    const mdFile = result.files.find((file) => file.path.endsWith("README.md"));
    expect(mdFile).toBeUndefined();
  });

  it("summarizes analyzed files only", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as FunctionCountsResult;

    expect(result.summary.total_functions).toBe(3);
    expect(result.summary.total_files_analyzed).toBe(2);
    expect(result.summary.files_with_no_functions).toBe(1);
  });

  it("counts files with zero functions", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as FunctionCountsResult;

    const typesFile = result.files.find((file) => file.path.endsWith("types.ts"));
    expect(typesFile?.language).toBe("typescript");
    expect(typesFile?.function_count).toBe(0);
    expect(typesFile?.functions).toEqual([]);
  });

  it("sorts by count ascending", async () => {
    const response = await handler({ path: testDir, sort_by: "count_asc" });
    const result = parseContent(response) as FunctionCountsResult;

    // README.md has no parser, so only the two TypeScript files appear
    expect(result.files.map((f) => [f.path, f.function_count])).toEqual([
      ["types.ts", 0],
      ["utils.ts", 3],
    ]);
  });
});

describe("path handling and filtering", () => {
  it("counts only the given file when the path is a file", async () => {
    const response = await handler({ path: join(testDir, "utils.ts") });
    const result = parseContent(response) as FunctionCountsResult;

    expect(result.is_directory).toBe(false);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.function_count).toBe(3);
  });

  it("filters by grep keyword matching function names", async () => {
    const response = await handler({ path: testDir, grep: "add" });
    const result = parseContent(response) as FunctionCountsResult;

    // Only `add` matches, and function_count reflects the filtered count
    const utilsFile = result.files.find((f) => f.path.endsWith("utils.ts"));
    expect(utilsFile?.functions.map((fn) => fn.name)).toEqual(["add"]);
    expect(utilsFile?.function_count).toBe(1);
  });

  it("grep filter matches file paths", async () => {
    const response = await handler({ path: testDir, grep: "utils" });
    const result = parseContent(response) as FunctionCountsResult;

    // Only utils.ts matches by path, and it keeps all its functions
    expect(result.files.map((f) => [f.path, f.function_count])).toEqual([["utils.ts", 3]]);
  });
});

describe("get_functions - request limits", () => {
  it.each([
    ["with an extension filter", { extensions: ["ts"] }],
    // The cap is applied by walkSourceFiles as it yields, so a leading non-source
    // file (README.md here) is skipped without spending the budget. Slicing the
    // path list up front instead used to return an empty analysis.
    ["without spending the cap on an unparseable file", {}],
  ])("analyzes at most max_files files %s", async (_case, filters) => {
    const response = await handler({ path: testDir, max_files: 1, ...filters });
    const result = parseContent(response) as FunctionCountsResult;

    expect(result.summary.total_files_analyzed).toBe(1);
  });
});
