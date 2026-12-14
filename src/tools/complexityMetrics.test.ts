import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Parser from "tree-sitter";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import type * as TreeSitterModule from "../lib/treeSitter.js";
import { scratchDir, scratchFiles } from "../testUtils/scratchDir.js";
import { firstItem, getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { ComplexityMetricsResult, SupportedLanguage } from "../types/index.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";

// A file containing this marker simulates a parse-time throw, so tests can verify
// that one unparsable file is skipped instead of aborting the whole scan. Other
// treeSitter exports (countImports, getFunctionNodeTypes) pass through untouched.
vi.mock("../lib/treeSitter.js", async (importOriginal) => {
  const actual = await importOriginal<typeof TreeSitterModule>();
  /** Throws for sources containing the BOOM marker; otherwise delegates to the real parser. */
  const parseCode = async (
    code: string,
    language: SupportedLanguage
  ): Promise<Parser.Tree | null> => {
    if (code.includes("// BOOM")) {
      throw new Error("Simulated parse failure");
    }
    return actual.parseCode(code, language);
  };
  return { ...actual, parseCode: vi.fn(parseCode) };
});

let testDir: string;
const handler = getToolHandler(registerComplexityMetricsTool, "get_complexity_metrics");

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-cmplx-test-"));

  await writeFile(
    join(testDir, "nested.ts"),
    `export function deepNesting(x: number): number {
  if (x > 0) {
    for (let i = 0; i < x; i++) {
      if (i % 2 === 0) {
        while (i > 0) {
          if (i === 5) {
            return i;
          }
          i--;
        }
      }
    }
  }
  return 0;
}
`
  );

  await writeFile(
    join(testDir, "manyParams.ts"),
    `export function tooManyParams(
  a: string,
  b: string,
  c: number,
  d: number,
  e: boolean,
  f: boolean,
  g: object,
  h: object
): void {
  console.log(a, b, c, d, e, f, g, h);
}

export function fewParams(x: number, y: number): number {
  return x + y;
}
`
  );

  await writeFile(
    join(testDir, "withImports.ts"),
    `import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

export function doSomething(flag: boolean): boolean {
  if (flag && tmpdir()) {
    return true;
  }
  return false;
}
`
  );
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("core metrics", () => {
  it("reports hotspots for nesting and parameter counts", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as ComplexityMetricsResult;

    const nestingFile = result.files.find((file) => file.path.endsWith("nested.ts"));
    const paramsFile = result.files.find((file) => file.path.endsWith("manyParams.ts"));

    expect(nestingFile?.hotspots.map((h) => [h.function, h.issue, h.value])).toEqual([
      ["deepNesting", "nesting_depth", 5],
    ]);
    expect(paramsFile?.hotspots.map((h) => [h.function, h.issue, h.value])).toEqual([
      ["tooManyParams", "parameters", 8],
    ]);
  });

  it("summarizes overall complexity metrics", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.summary.files_analyzed).toBe(3);
    expect(result.summary.total_hotspots).toBe(2);
    expect(result.summary.most_complex_file?.path).toContain("nested.ts");

    const importStats = result.files.find((file) => file.path.endsWith("withImports.ts"));
    expect(importStats?.metrics.dependency_count).toBe(3);
  });
});

describe("output options", () => {
  it("respects limit parameter", async () => {
    // Use extension filter to ensure predictable results (TypeScript files only)
    const response = await handler({ path: testDir, limit: 1, extensions: [".ts"] });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.files).toHaveLength(1);
    // Should return the most complex TypeScript file
    expect(result.files[0]?.path).toContain("nested.ts");
  });

  it("returns summary only when requested", async () => {
    const response = await handler({ path: testDir, summary_only: true });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.summary.files_analyzed).toBe(3);
    expect(result.files).toHaveLength(0);
    expect(response.structuredContent).toHaveProperty("_meta.item_count", 0);
    const limited = await handler({ path: testDir, limit: 1 });
    expect(limited.structuredContent).toMatchObject({
      _meta: { item_count: 1 },
      summary: result.summary,
    });
  });
});

describe("edge cases", () => {
  it("counts a zero-parameter arrow without raising a parameter hotspot", async () => {
    const dir = await scratchFiles({
      "arrows.ts": `export const noParams = () => {
  return 42;
};

export const withParams = (a: number, b: number) => a + b;
`,
    });

    const response = await handler({ path: join(dir, "arrows.ts") });
    const result = parseContent(response) as ComplexityMetricsResult;

    // Should analyze both functions, with 0 and 2 parameters
    expect(result.files[0]?.metrics).toMatchObject({ function_count: 2, max_parameters: 2 });
    // Neither should trigger parameter hotspot (0 and 2 params respectively)
    const paramHotspots = result.files[0]?.hotspots.filter((h) => h.issue === "parameters") ?? [];
    expect(paramHotspots).toHaveLength(0);
  });

  it("counts one parameter for unparenthesized single-param arrows", async () => {
    const dir = await scratchFiles({ "bareArrow.ts": `export const dbl = x => x * 2;\n` });

    const response = await handler({ path: join(dir, "bareArrow.ts") });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.files[0]?.metrics.max_parameters).toBe(1);
  });

  it("reports the same nesting depth for arrows and function declarations", async () => {
    // Identical 4-deep if-nesting; neither variant may exceed the threshold
    const body = `  if (n > 0) {
    if (n > 1) {
      if (n > 2) {
        if (n > 3) {
          return n;
        }
      }
    }
  }
  return 0;`;
    const dir = await scratchFiles({
      "nestingParity.ts":
        `export function declNested(n: number): number {\n${body}\n}\n\n` +
        `export const arrowNested = (n: number): number => {\n${body}\n};\n`,
    });

    const response = await handler({ path: join(dir, "nestingParity.ts") });
    const result = parseContent(response) as ComplexityMetricsResult;

    // Pre-fix the arrow counted its own node (depth 5) and produced a hotspot
    const nestingHotspots = firstItem(result.files).hotspots.filter(
      (h) => h.issue === "nesting_depth"
    );
    expect(nestingHotspots).toHaveLength(0);
  });

  it("flags arrows and declarations at the same depth once over the threshold", async () => {
    const body = `  if (n > 0) {
    if (n > 1) {
      if (n > 2) {
        if (n > 3) {
          if (n > 4) {
            return n;
          }
        }
      }
    }
  }
  return 0;`;
    const dir = await scratchFiles({
      "nestingParityDeep.ts":
        `export function declDeep(n: number): number {\n${body}\n}\n\n` +
        `export const arrowDeep = (n: number): number => {\n${body}\n};\n`,
    });

    const response = await handler({ path: join(dir, "nestingParityDeep.ts") });
    const result = parseContent(response) as ComplexityMetricsResult;

    const nestingHotspots =
      result.files[0]?.hotspots.filter((h) => h.issue === "nesting_depth") ?? [];
    expect(nestingHotspots).toHaveLength(2);
    // Both report the true depth of 5; the arrow must not add itself
    expect(nestingHotspots.map((h) => h.value)).toEqual([5, 5]);
  });

  it("reports no files and no most complex file for an empty directory", async () => {
    const emptyDir = await scratchDir();

    const response = await handler({ path: emptyDir });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.files).toHaveLength(0);
    expect(result.summary.files_analyzed).toBe(0);
    expect(result.summary.most_complex_file).toBeNull();
  });
});

describe("get_complexity_metrics - request limits and path validation", () => {
  it("analyzes at most max_files files", async () => {
    const response = await handler({ path: testDir, max_files: 1 });
    const result = parseContent(response) as ComplexityMetricsResult;

    expect(result.summary.files_analyzed).toBe(1);
  });

  it("analyzes every file when max_files exceeds the file count", async () => {
    const capped = parseContent(
      await handler({ path: testDir, max_files: 99 })
    ) as ComplexityMetricsResult;
    const uncapped = parseContent(await handler({ path: testDir })) as ComplexityMetricsResult;

    expect(capped.summary.files_analyzed).toBe(uncapped.summary.files_analyzed);
    expect(capped.summary.files_analyzed).toBe(3);
  });

  it("returns an error response for a path that does not exist", async () => {
    const response = await handler({ path: join(testDir, "does-not-exist-12345") });

    expect(response.isError).toBe(true);
    const failure = parseContent(response) as { error: { code: string } };
    expect(failure.error.code).toBe("PATH_NOT_FOUND");
  });
});

describe("get_complexity_metrics - resilience", () => {
  it("skips a file that throws during parsing and still reports the rest", async () => {
    const dir = await scratchFiles({
      "boom.ts": `// BOOM\nexport function shouldBeSkipped(): void {}\n`,
      "ok.ts": `export function kept(flag: boolean): number {\n  return flag ? 1 : 0;\n}\n`,
    });

    const response = await handler({ path: dir });
    expect(response.isError).toBeFalsy();

    const result = parseContent(response) as ComplexityMetricsResult;
    expect(result.files.map((file) => file.path)).toEqual(["ok.ts"]);
  });
});
