import { join } from "node:path";
import { expect, it } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import { type InventoryItem, codeInventoryResultSchema } from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";

const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");
/** Runs the inventory handler on a checked-in source fixture. */
async function items(file: string, includePrivate = false): Promise<InventoryItem[]> {
  const response = await handler({
    path: join(import.meta.dirname, "../../tests/fixtures/inventory-ownership", file),
    include_private: includePrivate,
  });
  return codeInventoryResultSchema.parse(parseContent(response)).inventory.flatMap((f) => f.items);
}
it("classifies each file binding independently and resolves CommonJS aliases", async () => {
  const result = await items("bindings.js");
  expect(result.map((i) => [i.name, i.type, i.exported])).toEqual([
    ["Box", "constant", false],
    ["fn", "function", true],
    ["alias", "constant", false],
    ["stream", "function", true],
    ["View", "class", false],
    ["shadow", "function", false],
  ]);
  expect(result.find((i) => i.name === "View")?.methods?.map((m) => m.name)).toEqual([
    "renderField",
  ]);
});
it("resolves inline, conditional, module and singleton visibility", async () => {
  const result = await items("visibility.rb");
  expect(result.map((i) => [i.name, i.exported])).toEqual([
    ["visible", false],
    ["Widget", false],
    ["export", false],
  ]);
  expect(result.find((i) => i.name === "Widget")?.methods?.map((m) => [m.name, m.line])).toEqual([
    ["twin", 12],
    ["run", 16],
  ]);
  const full = await items("visibility.rb", true);
  expect(full.map((i) => i.name)).toEqual(["hidden", "visible", "Widget", "export"]);
  expect(full.find((i) => i.name === "Widget")?.methods?.map((m) => m.visibility)).toEqual([
    "private",
    "private",
    "public",
    "private",
    "public",
  ]);
});
it("keeps template members under their declaring record", async () => {
  const result = await items("templates.cpp");
  expect(result.map((i) => i.name)).toEqual(["Box", "Detached::push"]);
  expect(result[0]?.methods?.map((m) => m.name)).toEqual(["visit", "push"]);
});
it("keeps Python protocol methods public and nested definitions unexported", async () => {
  const result = await items("special.py");
  expect(result[0]?.methods?.map((m) => m.name)).toEqual(["__init__", "__str__"]);
  expect(result.find((i) => i.name === "export")?.exported).toBe(false);
});

it("distinguishes forwarding exports from local TypeScript export assignments", async () => {
  expect(await items("forward.ts")).toEqual([
    { name: "helper", type: "constant", line: 1, exported: false },
  ]);
  expect(await items("assignment.cts")).toEqual([
    { name: "Service", type: "class", line: 1, exported: true },
  ]);
});

it("keeps a C record named export unexported", async () => {
  expect(await items("names.c")).toEqual([
    { name: "export", type: "class", line: 1, exported: false },
  ]);
});
it("omits Go method locals and attaches external-test methods to their own type", async () => {
  expect(await items("methods.go", true)).toEqual([]);
  const result = await items("methods_test.go");
  expect(result[0]?.methods?.map((method) => method.name)).toEqual(["Inspect"]);
});

it("keeps the factory under its owner and ignores the callback field", async () => {
  const result = await items("declarators.cpp");
  expect(result.map((item) => item.name)).toEqual(["Api", "named"]);
  expect(result[0]?.methods?.map((method) => method.name)).toEqual(["factory"]);
});
