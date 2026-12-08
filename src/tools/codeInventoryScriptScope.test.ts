import { expect, it } from "vitest";
import { parseRoot } from "../testUtils/syntaxNodes.js";
import { scriptResolver } from "./codeInventoryScriptScope.js";

/**
 * The resolver names the scope that binds a reference. get_prop_drilling counts
 * a parameter as forwarded only when the reference resolves to the function
 * that declares it, so these pin which node each binding form resolves to.
 */

/** Resolves the last `name` identifier in the source and returns its scope's node type. */
async function scopeTypeOfLastUse(source: string, name: string): Promise<string | undefined> {
  const root = await parseRoot(source, "javascript");
  const use = root.descendantsOfType("identifier").findLast((node) => node.text === name);
  if (!use) throw new Error(`No identifier ${name} in source`);
  return scriptResolver(root)(use, name)?.type;
}

it.each([
  [
    "resolves a use inside a for-of var loop to the loop, not the function parameter",
    "function outer(item) { for (var item of items) { send(item); } }",
    "item",
    "for_in_statement",
  ],
  [
    "resolves a use after a for-of var loop to the enclosing function",
    "function outer() { for (var item of items) {} send(item); }",
    "item",
    "function_declaration",
  ],
  [
    "leaves a use after a for-of const loop unresolved",
    "function outer() { for (const item of items) {} send(item); }",
    "item",
    undefined,
  ],
  [
    "resolves a var in a class static block to the block, not the enclosing function",
    "function outer(item) { class K { static { var item = 1; send(item); } } }",
    "item",
    "class_static_block",
  ],
  [
    "resolves a named generator expression's own name to the generator",
    "function outer(next) { return function* next() { send(next); }; }",
    "next",
    "generator_function",
  ],
] as const)("%s", async (_label, source, name, expected) => {
  expect(await scopeTypeOfLastUse(source, name)).toBe(expected);
});
