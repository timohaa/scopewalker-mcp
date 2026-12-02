import { expect, it } from "vitest";
import { exportFlags, inventoryItems } from "../testUtils/inventoryItems.js";

/**
 * CommonJS export detection depends on `module` and `exports` naming the real
 * module objects. These pin which local declarations shadow them and which do not.
 */

it("ignores a var in a class static block that shares a module object's name", async () => {
  const items = await inventoryItems(
    "legacy.js",
    `class Registry {
  static {
    var module = {};
    var exports = {};
  }
}
function helper() {}
function other() {}
module.exports = { helper };
exports.other = other;
`
  );

  expect(exportFlags(items)).toEqual([
    ["Registry", false],
    ["helper", true],
    ["other", true],
  ]);
});

it("ignores a var in a TypeScript namespace that shares a module object's name", async () => {
  const items = await inventoryItems(
    "legacy.ts",
    `namespace Shim {
  var module = {};
}
function helper() {}
module.exports = { helper };
`
  );

  expect(exportFlags(items)).toEqual([["helper", true]]);
});

it.each([
  ["a top-level for-of var", "for (var exports of sources) {}\nexports.helper = helper;"],
  ["a top-level for-in var", "for (var exports in sources) {}\nexports.helper = helper;"],
  [
    "a for-of var in the enclosing function",
    "function setup() {\n  for (var exports of sources) {}\n  exports.helper = helper;\n}",
  ],
  [
    "a named generator function expression",
    "(function* exports() {\n  exports.helper = helper;\n})();",
  ],
  ["a named function expression", "(function exports() {\n  exports.helper = helper;\n})();"],
])("does not read an export through `exports` shadowed by %s", async (_label, statements) => {
  const items = await inventoryItems("legacy.js", `function helper() {}\n${statements}\n`);

  expect(items.find((item) => item.name === "helper")?.exported).toBe(false);
});

it("still reads an export when a for-of loop binds `exports` with let", async () => {
  const items = await inventoryItems(
    "legacy.js",
    `function helper() {}
for (let exports of sources) {}
exports.helper = helper;
`
  );

  expect(exportFlags(items)).toEqual([["helper", true]]);
});
