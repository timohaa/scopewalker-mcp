import { expect, it } from "vitest";
import { declaratorChain } from "../lib/functionNames.js";
import { detectGrammar } from "../lib/treeSitter.js";
import { inventoryItems, methodNames } from "../testUtils/inventoryItems.js";
import { firstNodeOfType, parseRoot } from "../testUtils/syntaxNodes.js";
import { analyzeFileDocumentation } from "./documentationCoverageAnalysis.js";

it.each(["class Foo final", "class [[deprecated]] Foo", "class Foo [[attr]]"])(
  "selects the C++ grammar for %s in a .h file",
  (prefix) => {
    expect(detectGrammar("api.h", prefix + " {};")).toBe("cpp");
  }
);

it.each(["&&", "&"])("finds the binding of a %s reference parameter pack", async (ref) => {
  const root = await firstNodeOfType(
    `template<class... Ts> void f(Ts${ref}... args) {}`,
    "cpp",
    "reference_declarator"
  );
  expect(declaratorChain(root).at(-1)?.text).toBe("args");
});

it("inventories each method in a mixed field declaration", async () => {
  const items = await inventoryItems("api.hpp", "struct Api { int data, first(), second(); };");
  expect(methodNames(items, "Api")).toEqual(["first", "second"]);
});

it.each(["c", "cpp"] as const)("counts every prototype in a %s declaration", async (language) => {
  const source = "int foo(int), value, bar(double);";
  const rootNode = await parseRoot(source, language);
  const { symbols } = analyzeFileDocumentation({
    rootNode,
    lines: [source],
    language,
    filePath: "api.h",
  });
  expect(symbols.map((s) => s.item.name)).toEqual(["foo", "bar"]);
});
