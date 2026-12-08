import { expect, it } from "vitest";
import { firstNodeOfType, parseRoot } from "../testUtils/syntaxNodes.js";
import { calculateCyclomaticComplexity } from "./complexityMetricsCyclomatic.js";
import { collectSubtreeNestingDepths } from "./complexityMetricsNesting.js";
import { countParameters } from "./complexityMetricsParameters.js";

it.each([
  [
    "ignores a parenthesized Python match wildcard with a comment",
    "python",
    "match x:\n    case (\n        _ # catch all\n    ): pass",
    1,
  ],
  ["ignores an unguarded Ruby pattern wildcard", "ruby", "case x\nin _\n 0\nend", 1],
  ["counts a guarded Ruby pattern wildcard", "ruby", "case x\nin _ if guard\n 1\nend", 2],
  [
    "counts a guarded Rust grouped wildcard",
    "rust",
    "fn f(x:i32) {match x { (_) if ok => 2, _ => 0 }}",
    2,
  ],
  ["ignores an unguarded Rust grouped wildcard", "rust", "fn f(x:i32) {match x { (_) => 1 }}", 1],
  ["ignores an OR-ed Rust wildcard", "rust", "fn f(x:i32) {match x { _ | _ => 0 }}", 1],
] as const)("%s", async (_label, lang, source, score) => {
  expect(calculateCyclomaticComplexity(await parseRoot(source, lang))).toBe(score);
});
it("omits Ruby's keyword rejection marker from the arity", async () => {
  expect(
    countParameters(await firstNodeOfType("def f(x, **nil); end", "ruby", "method"), "ruby")
  ).toBe(1);
});
it.each(["function(x){}", "function*(x){}"])(
  "counts %s as nesting only when enclosed",
  async (fn) => {
    const depth = async (source: string): Promise<number> =>
      Math.max(
        0,
        ...collectSubtreeNestingDepths(await parseRoot(source, "javascript"), "javascript")
      );
    expect(await depth("map(" + fn + ")")).toBe(1);
    expect(await depth("const f=" + fn)).toBe(0);
  }
);
