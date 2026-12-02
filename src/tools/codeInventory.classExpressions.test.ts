import { expect, it } from "vitest";
import { inventoryItems } from "../testUtils/inventoryItems.js";

/**
 * A TS/JS class expression binds its name inside its own body only, so the
 * name is no declaration of the module. Ruby's class declaration shares the
 * `class` node type and must stay listed.
 */

it.each(["classes.ts", "classes.js"])(
  "does not list the inner name of a class expression in %s",
  async (fileName) => {
    const items = await inventoryItems(
      fileName,
      `const Bound = class Inner { run() {} };
register(class Passed {});
class Declared { run() {} }
`
    );

    expect(items.map((item) => [item.name, item.type])).toEqual([
      ["Bound", "constant"],
      ["Declared", "class"],
    ]);
  }
);

it("still lists a Ruby class declaration", async () => {
  const items = await inventoryItems("widget.rb", "class Widget\n  def draw; end\nend\n");

  expect(items.map((item) => [item.name, item.type])).toEqual([["Widget", "class"]]);
});
