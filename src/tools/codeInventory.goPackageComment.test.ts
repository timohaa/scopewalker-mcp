import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { firstItem, getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CodeInventoryResult } from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";

const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");

it("attaches a Go method across files when a comment sits inside the package clause", async () => {
  const dir = await scratchFiles({
    "point.go": "package geometry\n\ntype Point struct{}\n",
    "methods.go": 'package /* shapes */ geometry\n\nfunc (p Point) Name() string { return "" }\n',
  });

  const result = parseContent(await handler({ path: dir })) as CodeInventoryResult;

  expect(result.inventory.map((file) => file.file)).toEqual(["point.go"]);
  const point = firstItem(firstItem(result.inventory).items);
  expect(point.methods?.map((method) => method.name)).toEqual(["Name"]);
});
