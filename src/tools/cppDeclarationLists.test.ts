import { expect, it } from "vitest";
import { inventoryItems, methodNames } from "../testUtils/inventoryItems.js";
import { parseRoot } from "../testUtils/syntaxNodes.js";
import { analyzeFileDocumentation } from "./documentationCoverageAnalysis.js";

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
