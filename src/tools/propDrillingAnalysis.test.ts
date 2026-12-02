import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Parser from "tree-sitter";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as TreeSitterModule from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";
import type { FileParameterAnalysis } from "../types/propDrilling.js";
import { aggregateParameters, analyzeFilesForParameters } from "./propDrillingAnalysis.js";

// A file containing this marker simulates a parser that returns no tree (as
// happens when a grammar fails to load), so tests can verify the file is
// skipped instead of aborting the whole scan.
vi.mock("../lib/treeSitter.js", async (importOriginal) => {
  const actual = await importOriginal<typeof TreeSitterModule>();
  /** Parses normally, but throws for code containing a "// BOOM" marker. */
  const parseCode = async (
    code: string,
    language: SupportedLanguage
  ): Promise<Parser.Tree | null> => {
    if (code.includes("// NO_TREE")) {
      return null;
    }
    return actual.parseCode(code, language);
  };
  return { ...actual, parseCode: vi.fn(parseCode) };
});

describe("aggregateParameters", () => {
  it("groups parameters across files and assigns risk", () => {
    const analyses: FileParameterAnalysis[] = [
      {
        path: "Page.tsx",
        language: "typescript",
        parameters: [
          { name: "userId", functionName: "Page", line: 1, isForwarded: true },
          { name: "theme", functionName: "Page", line: 1, isForwarded: true },
        ],
      },
      {
        path: "Layout.tsx",
        language: "typescript",
        parameters: [
          { name: "userId", functionName: "Layout", line: 1, isForwarded: true },
          { name: "theme", functionName: "Layout", line: 1, isForwarded: false },
        ],
      },
      {
        path: "Sidebar.tsx",
        language: "typescript",
        parameters: [{ name: "userId", functionName: "Sidebar", line: 1, isForwarded: true }],
      },
      {
        path: "UserMenu.tsx",
        language: "typescript",
        parameters: [{ name: "userId", functionName: "UserMenu", line: 1, isForwarded: false }],
      },
    ];

    const result = aggregateParameters(analyses, 3);
    // Only userId has 4 occurrences (>= 3)
    expect(result.map((p) => p.name)).toEqual(["userId"]);

    const userId = result[0];
    expect(userId?.occurrences).toBe(4);
    expect(userId?.forwarding_evidence).toBe(3);
    expect(userId?.risk).toBe("high"); // 4 occurrences, 3/4 = 0.75 ratio
    expect(userId?.files).toHaveLength(4);
  });

  it("sorts by occurrences descending", () => {
    const analyses: FileParameterAnalysis[] = ["a", "b", "c", "d"].map((file, i) => ({
      path: `${file}.ts`,
      language: "typescript",
      parameters: (i < 3 ? ["alpha", "beta"] : ["beta"]).map((name) => ({
        name,
        functionName: `fn${String(i)}`,
        line: 1,
        isForwarded: true,
      })),
    }));

    // beta has 4 occurrences, alpha 3
    expect(aggregateParameters(analyses, 3).map((p) => p.name)).toEqual(["beta", "alpha"]);
  });
});

/** Builds one single-parameter file per flag, each holding `token` forwarded or not. */
function tokenInFiles(forwarded: boolean[]): FileParameterAnalysis[] {
  return forwarded.map((isForwarded, i) => ({
    path: `${String(i)}.ts`,
    language: "typescript",
    parameters: [{ name: "token", functionName: `fn${String(i)}`, line: 1, isForwarded }],
  }));
}

it.each([
  ["drops 2 occurrences below a threshold of 3", [true, true], 3, []],
  ["assigns low risk to 3 occurrences with no forwarding", [false, false, false], 3, ["low"]],
  ["assigns medium risk to 3 occurrences with forwarding", [true, true, false], 3, ["medium"]],
  // Too few occurrences for the ">= 3" medium path, but the
  // "occurrences >= 2 && ratio > 0.5" alternative still applies.
  [
    "assigns medium risk to 2 occurrences with a forwarding ratio over 0.5",
    [true, true],
    2,
    ["medium"],
  ],
])("aggregateParameters %s", (_case, forwarded, minOccurrences, risks) => {
  const result = aggregateParameters(tokenInFiles(forwarded), minOccurrences);
  expect(result.map((p) => p.risk)).toEqual(risks);
});

describe("analyzeFilesForParameters", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "scopewalker-propdrilling-analysis-test-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("resolves function names declared through a function_declarator node", async () => {
    // C (and C++) wrap the function name in a function_declarator rather than
    // exposing it as a direct identifier child, exercising getFunctionName's
    // second lookup path.
    await writeFile(
      join(dir, "math.c"),
      `int add(int a, int b) {\n  return helper(a, b);\n}\n\nint helper(int a, int b) {\n  return a + b;\n}\n`
    );

    const { fileAnalyses } = await analyzeFilesForParameters({
      filePaths: ["math.c"],
      basePath: dir,
      isDirectory: true,
    });

    expect(fileAnalyses).toHaveLength(1);
    const names = fileAnalyses[0]?.parameters.map((p) => p.functionName);
    expect(names).toEqual(["add", "add", "helper", "helper"]);
  });

  it("falls back to <anonymous> when a function has no discoverable name", async () => {
    // An arrow passed straight to a call binds no name anywhere, unlike
    // `const run = (item) => ...`, which takes the name of its declarator.
    await writeFile(
      join(dir, "anon.ts"),
      `register((item: string) => {\n  return process(item);\n});\n`
    );

    const { fileAnalyses } = await analyzeFilesForParameters({
      filePaths: ["anon.ts"],
      basePath: dir,
      isDirectory: true,
    });

    expect(fileAnalyses).toHaveLength(1);
    expect(fileAnalyses[0]?.parameters).toEqual([
      { name: "item", functionName: "<anonymous>", line: 1, isForwarded: true },
    ]);
  });

  it("analyzes generator functions", async () => {
    await writeFile(
      join(dir, "generators.ts"),
      `function* pages(token: string) { yield fetchPage(token); }\nconst more = function* (cursor: string) { yield cursor; };\n`
    );

    const { fileAnalyses } = await analyzeFilesForParameters({
      filePaths: ["generators.ts"],
      basePath: dir,
      isDirectory: true,
    });

    expect(fileAnalyses[0]?.parameters).toEqual([
      { name: "token", functionName: "pages", line: 1, isForwarded: true },
      { name: "cursor", functionName: "more", line: 2, isForwarded: false },
    ]);
  });

  it("skips a file when the parser returns no tree", async () => {
    await writeFile(
      join(dir, "unparsable.ts"),
      `// NO_TREE\nfunction shouldBeSkipped(x: string) { return x; }\n`
    );
    await writeFile(
      join(dir, "ok.ts"),
      `function processRequest(token: string) { return token; }\n`
    );

    const { fileAnalyses, totalParamsScanned } = await analyzeFilesForParameters({
      filePaths: ["unparsable.ts", "ok.ts"],
      basePath: dir,
      isDirectory: true,
    });

    expect(fileAnalyses.map((f) => f.path)).toEqual(["ok.ts"]);
    expect(totalParamsScanned).toBe(1);
  });
});
