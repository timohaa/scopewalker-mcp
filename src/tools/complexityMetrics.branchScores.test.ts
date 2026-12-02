import { it, expect } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";
import { collectFunctions } from "./complexityMetricsFunctions.js";

const examples: [SupportedLanguage, string, number, number, number][] = [
  ["rust", "fn f(){ let c = |x| x; }", 1, 0, 1],
  ["rust", "fn f(){ let x = val; }", 0, 0, 1],
  ["python", "def f(x):\n match x:\n  case 1 if x:\n   if x: pass\n  case _: pass", 2, 3, 3],
  ["python", "def f(x):\n match x:\n  case _ if x: pass\n  case _: pass", 1, 1, 2],
  ["java", "class A { void f(){try(R r=open()){if(ok){}}} }", 2, 1, 2],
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
