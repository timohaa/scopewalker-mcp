import { expect, it } from "vitest";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import { declaredFunction, extractFunctionName } from "./functionNames.js";

/**
 * An explicit specialization names its function with a `template_function`
 * node, which must resolve like any other declarator name.
 */

it.each([
  ["a free function", `template<> void foo<int>(int a, int b) {}`, "foo<int>"],
  ["an out-of-line member", `template<> void W::foo<int>(int a, int b) {}`, "W::foo<int>"],
])("names an explicit specialization of %s", async (_case, code, expected) => {
  const fn = await firstNodeOfType(code, "cpp", "function_definition");
  expect(extractFunctionName(fn)).toBe(expected);
});

it("finds the parameter list of an explicit specialization", async () => {
  const fn = await firstNodeOfType(
    `template<> void foo<int>(int a, int b) {}`,
    "cpp",
    "function_definition"
  );
  const declared = declaredFunction(fn);
  expect(declared?.name.text).toBe("foo<int>");
  expect(declared?.fn.childForFieldName("parameters")?.namedChildCount).toBe(2);
});
