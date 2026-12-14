import { expect, it } from "vitest";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import { declaratorChain, extractFunctionName } from "./functionNames.js";

/**
 * Branch coverage for the shared name extractor.
 *
 * The tool-level regressions live in src/tools/functions.names.test.ts and
 * functions.arrowNames.test.ts; these cover the declarator shapes and binding
 * forms that no ordinary source file produces.
 */

it.each([
  // `(*)` declares no name at all; the grammar fills the gap with a zero-width
  // identifier, which must not become an empty function name.
  ["no name in an abstract declarator", `int (*)(void) { return 0; }`, null],
  ["through an attribute after the declarator", `void f(void) __attribute__((noreturn)) { }`, "f"],
  ["a K&R definition", `int main(argc, argv) int argc; char **argv; { return 0; }`, "main"],
])("extracts a C function name: %s", async (_case, code, expected) => {
  const fn = await firstNodeOfType(code, "c", "function_definition");
  expect(extractFunctionName(fn)).toBe(expected);
});

it.each([
  ["a destructured binding", `const [f] = [() => 1];`, null],
  ["a string-keyed object property", `const o = { "run": () => 1 };`, null],
  ["an assignment to a subscript", `handlers[key] = () => 1;`, null],
  ["a plain assignment to an identifier", `handler = () => 1;`, "handler"],
])("names an arrow bound through %s", async (_case, code, expected) => {
  const fn = await firstNodeOfType(code, "typescript", "arrow_function");
  expect(extractFunctionName(fn)).toBe(expected);
});

it.each(["&&", "&"])("finds the binding of a %s reference parameter pack", async (ref) => {
  const root = await firstNodeOfType(
    `template<class... Ts> void f(Ts${ref}... args) {}`,
    "cpp",
    "reference_declarator"
  );
  expect(declaratorChain(root).at(-1)?.text).toBe("args");
});
