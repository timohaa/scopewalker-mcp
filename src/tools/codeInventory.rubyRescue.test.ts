import { expect, it } from "vitest";
import { inventoryItems, methodNames } from "../testUtils/inventoryItems.js";

/**
 * Ruby keeps the statements of a `rescue` clause in a `then` child, one level
 * deeper than the bodies of `begin`, `else` and `ensure`.
 */

it("lists a class's defs from every clause of a begin/rescue", async () => {
  const items = await inventoryItems(
    "loader.rb",
    `class Loader
  begin
    def native; end
  rescue LoadError
    def fallback; end
  rescue StandardError => e
    def last_resort; end
  else
    def loaded; end
  ensure
    def cleanup; end
  end
end
`
  );

  expect(methodNames(items, "Loader")).toEqual([
    "native",
    "fallback",
    "last_resort",
    "loaded",
    "cleanup",
  ]);
  expect(items).toHaveLength(1);
});

it("lists a def from a rescue clause attached to the class body itself", async () => {
  const items = await inventoryItems(
    "loader.rb",
    `class Loader
  def native; end
rescue LoadError
  private

  def fallback; end
end
`
  );

  expect(items[0]?.methods).toEqual([
    { name: "native", line: 2, visibility: "public" },
    { name: "fallback", line: 6, visibility: "private" },
  ]);
});

it("lists a top-level def from a rescue clause as a function", async () => {
  const items = await inventoryItems(
    "script.rb",
    `begin
  def native; end
rescue LoadError
  def fallback; end
end
`
  );

  expect(items.map((item) => [item.name, item.type, item.line])).toEqual([
    ["native", "function", 2],
    ["fallback", "function", 4],
  ]);
});
