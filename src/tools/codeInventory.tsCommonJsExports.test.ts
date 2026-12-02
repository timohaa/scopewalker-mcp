import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CodeInventoryResult } from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";

/**
 * tree-sitter-typescript names a class with a `type_identifier`, unlike the
 * JavaScript grammar. These pin CommonJS export resolution for the TypeScript
 * declarations that bind a runtime value.
 */

const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");

/** Inventories one TypeScript source and returns each item's name and export flag. */
async function exportFlags(source: string): Promise<[string, boolean][]> {
  const dir = await scratchFiles({ "module.ts": source });
  const response = await handler({ path: join(dir, "module.ts"), include_private: true });
  const result = parseContent(response) as CodeInventoryResult;
  return (result.inventory[0]?.items ?? []).map((item) => [item.name, item.exported]);
}

it("marks TypeScript classes and enums listed in module.exports as exported", async () => {
  const flags = await exportFlags(
    [
      "class Svc {}",
      "abstract class Base {}",
      "enum Mode { On }",
      "class Internal {}",
      "module.exports = { Svc, Base, Mode };",
    ].join("\n")
  );

  expect(flags).toEqual([
    ["Svc", true],
    ["Base", true],
    ["Mode", true],
    ["Internal", false],
  ]);
});

it.each(["class Foo {}", "abstract class Foo {}", "enum Foo { On }"])(
  "lets an inner `%s` shadow a module-level name in module.exports",
  async (inner) => {
    const flags = await exportFlags(
      [
        "function Foo() {}",
        "function setup() {",
        `  ${inner}`,
        "  module.exports = { Foo };",
        "}",
      ].join("\n")
    );

    expect(flags.filter(([name]) => name === "Foo").map(([, exported]) => exported)).not.toContain(
      true
    );
    expect(flags).toContainEqual(["Foo", false]);
  }
);
