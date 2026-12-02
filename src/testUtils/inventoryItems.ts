import { join } from "node:path";
import { registerCodeInventoryTool } from "../tools/codeInventory.js";
import type { CodeInventoryResult, InventoryItem } from "../types/index.js";
import { scratchFiles } from "./scratchDir.js";
import { getToolHandler, parseContent } from "./toolTestHarness.js";

const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");

/**
 * Runs get_code_inventory on one source file and returns its items. The file
 * name's extension selects the language. Private symbols are included unless
 * `includePrivate` is false.
 */
export async function inventoryItems(
  fileName: string,
  source: string,
  includePrivate = true
): Promise<InventoryItem[]> {
  const dir = await scratchFiles({ [fileName]: source });
  const response = await handler({ path: join(dir, fileName), include_private: includePrivate });
  const result = parseContent(response) as CodeInventoryResult;
  return result.inventory.flatMap((file) => file.items);
}

/** Reduces items to [name, exported] pairs in source order. */
export function exportFlags(items: InventoryItem[]): [string, boolean][] {
  return items.map((item) => [item.name, item.exported]);
}

/** Lists the method names of the item called `name`, failing when it is absent. */
export function methodNames(items: InventoryItem[], name: string): string[] {
  const item = items.find((candidate) => candidate.name === name);
  if (!item) throw new Error(`No inventory item named ${name}`);
  return (item.methods ?? []).map((method) => method.name);
}
