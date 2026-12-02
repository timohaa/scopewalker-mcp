import { it, expect } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";
import { collectFunctions } from "./complexityMetricsFunctions.js";

const examples: [SupportedLanguage, string, number, number, number][] = [
  ["rust", "fn f(){ let c = |x| x; }", 1, 0, 1],
  ["rust", "fn f(){ let x = val; }", 0, 0, 1],
  ["python", "def f(x):\n match x:\n  case 1 if x:\n   if x: pass\n  case _: pass", 2, 3, 3],
  ["python", "def f(x):\n match x:\n  case _ if x: pass\n  case _: pass", 1, 1, 2],
  // An open sequence pattern is refutable even when every element is a wildcard.
  ["python", "def f(x):\n match x:\n  case _, 1: pass\n  case _,: pass\n  case _: pass", 1, 1, 3],
  ["java", "class A { void f(){try(R r=open()){if(ok){}}} }", 2, 1, 2],
  // A let chain is one flat node, so each of its && operators scores separately.
  ["rust", "fn f(){ if let Some(x) = a {} }", 1, 1, 2],
  ["rust", "fn f(){ if let Some(x) = a && let Some(y) = b {} }", 1, 2, 3],
  ["rust", "fn f(){ if a && b && let Some(y) = c && d {} }", 1, 4, 5],
  ["rust", "fn f(){ let c = |x| if x {1} else {0}; }", 2, 1, 2],
  ["rust", "fn f(){ let Some(x) = v else { if ok { log(); } return }; }", 2, 3, 3],
  ["typescript", "function f(){ a ??= b ?? c; a ||= b; a &&= c; a += d; }", 0, 4, 5],
  ["javascript", "function f(){ a ??= b ?? c; a ||= b; a &&= c; a &= d; }", 0, 4, 5],
  ["ruby", "def f\n a ||= b\n a &&= c\n a += d\nend", 0, 2, 3],
];
it.each(examples)(
  "measures %s branches in %s",
  async (language, source, nesting, cognitive, cyclomatic) => {
    const tree = await parseCode(source, language);
    if (!tree || tree.rootNode.hasError) throw new Error(source);
    expect(collectFunctions(tree.rootNode, language)[0]).toMatchObject({
      nesting,
      cognitive,
      cyclomatic,
    });
  }
);

it.each(["??", "??=", "&&=", "||="])("counts %s once in JS and TS", async (operator) => {
  for (const language of ["javascript", "typescript"] as const) {
    const tree = await parseCode(`function f(){ a ${operator} b; }`, language);
    if (!tree || tree.rootNode.hasError) throw new Error(operator);
    expect(collectFunctions(tree.rootNode, language)[0]).toMatchObject({
      nesting: 0,
      cognitive: 1,
      cyclomatic: 2,
    });
  }
});

/** Scores `f`, whose match has one literal arm followed by an arm with the given pattern. */
async function scoreSecondArm(pattern: string): Promise<number> {
  const source = `def f(x):\n match x:\n  case 1: pass\n  case ${pattern}: pass`;
  const tree = await parseCode(source, "python");
  if (!tree || tree.rootNode.hasError) throw new Error(source);
  const [scored] = collectFunctions(tree.rootNode, "python");
  if (!scored) throw new Error(source);
  return scored.cyclomatic;
}

it.each([
  "_",
  "y",
  "_ as y",
  "y as z",
  "(_)",
  "(y)",
  "((_))",
  "_ | _",
  "2 | _",
  "2 | y",
  "(_ | _) as z",
  "((_ as y) | _)",
  "(_ as a) as b",
])("leaves the irrefutable Python arm `case %s` out of cyclomatic", async (pattern) => {
  expect(await scoreSecondArm(pattern)).toBe(2);
});

it.each([
  "y if y > 0",
  "(_) if x",
  "Color.RED",
  "Point()",
  "[_]",
  "[y]",
  "(_,)",
  "(y, z)",
  "()",
  "{}",
  "2 | 3",
  "2 as y",
  "(2)",
  "(2 | 3) as y",
  "str() as s",
  "y,",
  "-1",
  "None",
])("counts the refutable Python arm `case %s` in cyclomatic", async (pattern) => {
  expect(await scoreSecondArm(pattern)).toBe(3);
});
