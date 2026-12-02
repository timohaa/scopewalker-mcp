import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import { firstItem, getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { FunctionCountsResult } from "../types/index.js";
import { collectFunctions } from "./complexityMetricsFunctions.js";
import { registerFunctionsTool } from "./functions.js";

let testDir: string;
const handler = getToolHandler(registerFunctionsTool, "get_functions");

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-func-nodetypes-test-"));
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

/** Writes one file and returns the functions found in it. */
async function functionsIn(file: string, code: string): Promise<{ name: string; line: number }[]> {
  const path = join(testDir, file);
  await writeFile(path, code);
  const result = parseContent(await handler({ path, detail: "counts" })) as FunctionCountsResult;
  return firstItem(result.files).functions;
}

// The TypeScript/JavaScript function-node list used to contain `function`, which
// names only the unnamed keyword token, so every declaration matched twice and
// produced a phantom <anonymous> on the same line. Generators were missing from
// the list entirely, and the phantom masked that by standing in for them.
describe("function node type coverage", () => {
  it("finds every function form exactly once", async () => {
    const functions = await functionsIn(
      "forms.ts",
      `function declared(): number { return 1; }
const expression = function (): number { return 2; };
const arrow = (): number => 3;
class K {
  method(): number { return 4; }
}
function* generator(): Generator<number> { yield 5; }
const generatorExpression = function* (): Generator<number> { yield 6; };
`
    );

    expect(functions).toHaveLength(6);
    // Every form here is bound to a name, either its own or the binding's.
    // Only an unbound function (a callback, an IIFE) is <anonymous>; see
    // functions.arrowNames.test.ts.
    expect(functions.map((f) => f.name)).toEqual([
      "declared",
      "expression",
      "arrow",
      "method",
      "generator",
      "generatorExpression",
    ]);
  });

  it("reports a lone declaration once, not twice", async () => {
    // The narrowest regression for the phantom: one function, one entry, and no
    // <anonymous> sharing its line.
    const functions = await functionsIn(
      "single.ts",
      `export function only(a: number) {\n  return a;\n}\n`
    );

    expect(functions).toEqual([{ name: "only", line: 1 }]);
  });

  it("finds a generator declaration by name", async () => {
    // Removing the phantom without adding the generator types would make this
    // file report zero functions.
    const functions = await functionsIn(
      "gen.ts",
      `function* ids(): Generator<number> {\n  yield 1;\n}\n`
    );

    expect(functions).toEqual([{ name: "ids", line: 1 }]);
  });
});

it("counts a written compact record constructor once in both analyses", async () => {
  const code =
    "record R(int x) {\n R { if (x < 0) throw new IllegalArgumentException(); }\n int twice() { return x * 2; }\n}\nrecord S(int x) {}";
  const expected = [
    { name: "R", line: 2 },
    { name: "twice", line: 3 },
  ];
  expect(await functionsIn("R.java", code)).toEqual(expected);
  const tree = await parseCode(code, "java");
  if (!tree) throw new Error("Java grammar unavailable");
  expect(collectFunctions(tree.rootNode, "java").map(({ name, line }) => ({ name, line }))).toEqual(
    expected
  );
});
