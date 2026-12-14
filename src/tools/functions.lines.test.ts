import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { FunctionLineCountsResult } from "../types/index.js";
import { registerFunctionsTool } from "./functions.js";

let testDir: string;
const linesHandler = getToolHandler(registerFunctionsTool, "get_functions");
/** Invokes get_functions in lines mode, matching the per-function metrics this suite covers. */
const handler = (args: Record<string, unknown>): ReturnType<typeof linesHandler> =>
  linesHandler({ ...args, detail: "lines" });

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-funclines-test-"));

  // app.ts has small functions
  await writeFile(
    join(testDir, "app.ts"),
    `export function shortFunc() {
  return 1;
}

export function mediumFunc(x: number): number {
  const a = x + 1;
  const b = a * 2;
  const c = b - 1;
  const d = c + 10;
  return d;
}

export function longFunc() {
  const line1 = 1;
  const line2 = 2;
  const line3 = 3;
  const line4 = 4;
  const line5 = 5;
  const line6 = 6;
  const line7 = 7;
  const line8 = 8;
  const line9 = 9;
  const line10 = 10;
  const line11 = 11;
  const line12 = 12;
  return line1 + line12;
}
`
  );

  // Generate a file with a large function (>50 lines) to test functionsOver50
  const bigFunctionLines = Array.from(
    { length: 55 },
    (_, i) => `  const v${String(i)} = ${String(i)};`
  ).join("\n");
  await writeFile(
    join(testDir, "big.ts"),
    `export function bigFunction() {\n${bigFunctionLines}\n  return v0;\n}\n`
  );

  // another.ts has a medium-sized largest function
  await writeFile(
    join(testDir, "another.ts"),
    `export function anotherFunc() {
  const x = 1;
  const y = 2;
  const z = 3;
  return x + y + z;
}
`
  );
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("sorting behavior", () => {
  it("returns per-function line counts ordered by size", async () => {
    const response = await handler({ path: join(testDir, "app.ts") });
    const result = parseContent(response) as FunctionLineCountsResult;

    const file = result.files.find((entry) => entry.path.endsWith("app.ts"));
    const namedFunctions = file?.functions.filter((fn) => fn.name !== "<anonymous>");

    expect(result.is_directory).toBe(false);
    expect(result.files).toHaveLength(1);
    expect(namedFunctions?.map((fn) => fn.name)).toEqual(["longFunc", "mediumFunc", "shortFunc"]);
    expect(result.summary.total_functions).toBe(3);
    expect(result.summary.largest_function?.name).toBe("longFunc");
    expect(result.summary.functions_over_50_lines).toBe(0);
  });

  it("sorts functions by name when sort_by is 'name'", async () => {
    // app.ts orders its functions identically by size and by name, so this
    // fixture puts the largest function in the middle of the alphabet.
    const dir = await scratchFiles({
      "order.ts": `export function beta() {\n  const a = 1;\n  const b = 2;\n  return a + b;\n}\n\nexport function alpha() {\n  return 1;\n}\n\nexport function gamma() {\n  const a = 1;\n  return a;\n}\n`,
    });

    const byName = parseContent(
      await handler({ path: dir, sort_by: "name" })
    ) as FunctionLineCountsResult;
    const bySize = parseContent(await handler({ path: dir })) as FunctionLineCountsResult;

    expect(byName.files[0]?.functions.map((fn) => fn.name)).toEqual(["alpha", "beta", "gamma"]);
    expect(bySize.files[0]?.functions.map((fn) => fn.name)).toEqual(["beta", "gamma", "alpha"]);
  });

  it("sorts functions ascending when sort_by is 'lines_asc'", async () => {
    const response = await handler({ path: testDir, sort_by: "lines_asc" });
    const result = parseContent(response) as FunctionLineCountsResult;

    const file = result.files.find((entry) => entry.path.endsWith("app.ts"));
    const namedFunctions = file?.functions.filter((fn) => fn.name !== "<anonymous>");

    expect(namedFunctions?.map((fn) => fn.name)).toEqual(["shortFunc", "mediumFunc", "longFunc"]);
  });

  it("sorts files by largest function ascending with lines_asc", async () => {
    const response = await handler({ path: testDir, sort_by: "lines_asc" });
    const result = parseContent(response) as FunctionLineCountsResult;

    // Files should be sorted by their largest function, ascending
    // another.ts (6 lines) < app.ts (14 lines) < big.ts (57 lines)
    const filePaths = result.files.map((f) => f.path);
    expect(filePaths).toEqual(["another.ts", "app.ts", "big.ts"]);
  });

  it("sorts files by name when sort_by is 'name'", async () => {
    // testDir orders its files identically by lines_asc and by name, so this
    // fixture puts the largest file in the middle of the alphabet.
    const dir = await scratchFiles({
      "beta.ts": "export function b() {\n  const x = 1;\n  const y = 2;\n  return x + y;\n}\n",
      "alpha.ts": "export function a() {\n  return 1;\n}\n",
      "gamma.ts": "export function g() {\n  const x = 1;\n  return x;\n}\n",
    });

    const byName = parseContent(
      await handler({ path: dir, sort_by: "name" })
    ) as FunctionLineCountsResult;
    const bySizeAsc = parseContent(
      await handler({ path: dir, sort_by: "lines_asc" })
    ) as FunctionLineCountsResult;

    expect(byName.files.map((f) => f.path)).toEqual(["alpha.ts", "beta.ts", "gamma.ts"]);
    expect(bySizeAsc.files.map((f) => f.path)).toEqual(["alpha.ts", "gamma.ts", "beta.ts"]);
  });
});

describe("filtering behavior", () => {
  it("filters out short functions when min_lines is provided", async () => {
    const response = await handler({ path: join(testDir, "app.ts"), min_lines: 5 });
    const result = parseContent(response) as FunctionLineCountsResult;

    const file = result.files.find((entry) => entry.path.endsWith("app.ts"));
    expect(file?.functions.map((fn) => fn.name)).toEqual(["longFunc", "mediumFunc"]);
    expect(result.summary.total_functions).toBe(2);
  });

  it("skips unsupported file types", async () => {
    const dir = await scratchFiles({
      "data.json": '{"key": "value"}',
      "code.ts": "export function kept() {\n  return 1;\n}\n",
    });

    const response = await handler({ path: dir });
    const result = parseContent(response) as FunctionLineCountsResult;

    // Should not include JSON file
    expect(result.files.map((f) => f.path)).toEqual(["code.ts"]);
  });

  it("keeps only files matching the extensions filter", async () => {
    const dir = await scratchFiles({
      "kept.ts": "export function kept() {\n  return 1;\n}\n",
      "dropped.js": "function dropped() {\n  return 1;\n}\n",
    });

    const response = await handler({ path: dir, extensions: [".ts"] });
    const result = parseContent(response) as FunctionLineCountsResult;

    expect(result.files.map((f) => f.path)).toEqual(["kept.ts"]);
  });

  it("filters by grep keyword matching function names", async () => {
    const response = await handler({ path: testDir, grep: "long" });
    const result = parseContent(response) as FunctionLineCountsResult;

    // Only longFunc matches, so only app.ts is listed
    expect(result.files.map((f) => [f.path, f.functions.map((fn) => fn.name)])).toEqual([
      ["app.ts", ["longFunc"]],
    ]);
  });

  it("grep filter matches file paths", async () => {
    const response = await handler({ path: testDir, grep: "big" });
    const result = parseContent(response) as FunctionLineCountsResult;

    // Only big.ts matches by path, and it keeps all its functions
    expect(result.files.map((f) => [f.path, f.functions.map((fn) => fn.name)])).toEqual([
      ["big.ts", ["bigFunction"]],
    ]);
  });
});

describe("metrics and thresholds", () => {
  it("counts functions over 50 lines correctly", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as FunctionLineCountsResult;

    // The bigFunction has 57 lines (1 + 55 + 1), so should count as over 50
    expect(result.summary.functions_over_50_lines).toBe(1);

    // Verify the big function is the largest
    expect(result.summary.largest_function?.name).toBe("bigFunction");
  });
});

describe("line statistics", () => {
  it("counts blank and comment lines within functions", async () => {
    // Create a file with functions containing blanks and comments
    const dir = await scratchFiles({
      "commented.ts": `export function withCommentsAndBlanks() {
  // This is a comment
  const x = 1;

  /* Multi-line
     comment */
  const y = 2;

  return x + y;
}
`,
    });

    const response = await handler({ path: join(dir, "commented.ts") });
    const result = parseContent(response) as FunctionLineCountsResult;

    const file = result.files.find((f) => f.path.includes("commented"));
    const fn = file?.functions.find((f) => f.name === "withCommentsAndBlanks");

    expect(fn?.lines).toEqual({ total: 10, code: 5, blank: 2, comment: 3 });
  });

  it("keeps line categories disjoint and non-negative", async () => {
    const dir = await scratchFiles({
      "edgeComments.ts": `export function blankInComment() { /*

*/ }

export function trailingComment() {
  const x = 1; // trailing comment
  return x;
}
`,
    });

    const response = await handler({ path: join(dir, "edgeComments.ts") });
    const result = parseContent(response) as FunctionLineCountsResult;
    const file = result.files.find((f) => f.path.includes("edgeComments"));

    // Blank line inside a block comment counts once, as comment; code stays non-negative
    const blankInComment = file?.functions.find((f) => f.name === "blankInComment");
    expect(blankInComment?.lines).toEqual({ total: 3, code: 2, blank: 0, comment: 1 });

    // A line with code and a trailing comment counts as code, not comment
    const trailingComment = file?.functions.find((f) => f.name === "trailingComment");
    expect(trailingComment?.lines).toEqual({ total: 4, code: 4, blank: 0, comment: 0 });
  });

  it("returns error for nonexistent path", async () => {
    const response = await handler({ path: "/nonexistent/path/12345" });
    expect(response.isError).toBe(true);

    const errorPayload = parseContent(response) as { error: { code: string } };
    expect(errorPayload.error.code).toBe("PATH_NOT_FOUND");
  });
});
