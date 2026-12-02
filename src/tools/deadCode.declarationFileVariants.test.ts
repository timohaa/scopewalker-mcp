import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

it("declares no candidates in .d.ts, .d.mts and .d.cts files", async () => {
  /** Builds declaration-file content whose names no other file mentions. */
  const declarations = (tag: string): string =>
    `export declare function described${tag}(): void;\ninterface Shape${tag} { a: number }\n`;
  const dir = await scratchFiles({
    "types.d.ts": declarations("Ts"),
    "types.d.mts": declarations("Mts"),
    "types.d.cts": declarations("Cts"),
    // An ordinary module with the same content still reports, so the scan is live.
    "plain.mts": "export function plain(): void {}\ninterface Local { a: number }\n",
  });

  const result = parseContent(await handler({ path: dir })) as DeadCodeResult;

  expect(result.dead_code.map((item) => [item.file, item.name])).toEqual([["plain.mts", "Local"]]);
  expect(result.unreferenced_exports.map((item) => [item.file, item.name])).toEqual([
    ["plain.mts", "plain"],
  ]);
  expect(result.summary.files_scanned).toBe(4);
});
