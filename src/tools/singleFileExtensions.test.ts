import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import { registerCodeInventoryTool } from "./codeInventory.js";
import { registerCodeSmellsTool } from "./codeSmells.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";
import { registerDeadCodeTool } from "./deadCode.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";
import { registerFunctionsTool } from "./functions.js";
import { registerPropDrillingTool } from "./propDrilling.js";

/**
 * A file target obeys `extensions` exactly as a directory target does, so naming
 * one file with a filter that excludes it analyzes nothing.
 */

const sampleFile = resolve(import.meta.dirname, "../__fixtures__/sample.ts");

interface ScanSummary {
  summary: Record<string, unknown>;
}

it.each([
  ["get_functions", registerFunctionsTool, "total_files_analyzed"],
  ["get_code_smells", registerCodeSmellsTool, "total_files_scanned"],
  ["get_code_inventory", registerCodeInventoryTool, "total_files"],
  ["get_complexity_metrics", registerComplexityMetricsTool, "files_analyzed"],
  ["find_dead_code", registerDeadCodeTool, "files_scanned"],
  ["get_documentation_coverage", registerDocumentationCoverageTool, "files_analyzed"],
  ["get_prop_drilling", registerPropDrillingTool, "files_analyzed"],
] as const)("%s applies extensions to a single file", async (toolName, register, counter) => {
  const handler = getToolHandler(register, toolName);
  /** Counts the files one call analyzed under an extension filter. */
  const filesScanned = async (extensions: string[]): Promise<unknown> => {
    const result = parseContent(await handler({ path: sampleFile, extensions })) as ScanSummary;
    return result.summary[counter];
  };

  expect(await filesScanned([".py"])).toBe(0);
  expect(await filesScanned([".py", ".TS"])).toBe(1);
});
