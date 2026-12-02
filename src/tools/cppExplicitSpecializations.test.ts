import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { firstItem, getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type {
  CodeInventoryResult,
  ComplexityMetricsResult,
  DeadCodeResult,
  FunctionCountsResult,
  PropDrillingResult,
} from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";
import { registerDeadCodeTool } from "./deadCode.js";
import { registerFunctionsTool } from "./functions.js";
import { registerPropDrillingTool } from "./propDrilling.js";

/**
 * A C++ explicit specialization (`template<> void foo<int>(...)`) is a named
 * function with parameters in every tool that lists functions.
 */

/** Writes a called template, its specialization and the caller into a scratch directory. */
function writeSpecialization(): Promise<string> {
  return scratchFiles({
    "spec.cpp": `template <class T> static void scale(T width, T height, T depth) {}
template<> void scale<int>(int width, int height, int depth) {}
int main() { scale(1, 2, 3); return 0; }
`,
  });
}

it("get_functions names the specialization", async () => {
  const handler = getToolHandler(registerFunctionsTool, "get_functions");
  const result = parseContent(
    await handler({ path: await writeSpecialization() })
  ) as FunctionCountsResult;
  expect(firstItem(result.files).functions.map((fn) => fn.name)).toEqual([
    "scale",
    "scale<int>",
    "main",
  ]);
});

it("get_complexity_metrics counts the specialization's parameters", async () => {
  const handler = getToolHandler(registerComplexityMetricsTool, "get_complexity_metrics");
  const result = parseContent(
    await handler({ path: await writeSpecialization() })
  ) as ComplexityMetricsResult;
  // Two functions with three parameters and one with none.
  expect(firstItem(result.files).metrics.avg_parameters).toBe(2);
});

it("get_prop_drilling attributes parameters to the specialization", async () => {
  const handler = getToolHandler(registerPropDrillingTool, "get_prop_drilling");
  const result = parseContent(
    await handler({ path: await writeSpecialization(), min_occurrences: 2 })
  ) as PropDrillingResult;
  const functionsByParameter = Object.fromEntries(
    result.threaded_parameters.map((param) => [param.name, param.functions])
  );
  expect(functionsByParameter).toEqual({
    width: ["scale", "scale<int>"],
    height: ["scale", "scale<int>"],
    depth: ["scale", "scale<int>"],
  });
});

it("get_code_inventory lists the specialization", async () => {
  const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");
  const result = parseContent(
    await handler({ path: await writeSpecialization() })
  ) as CodeInventoryResult;
  expect(firstItem(result.inventory).items.map((item) => item.name)).toEqual([
    "scale",
    "scale<int>",
    "main",
  ]);
});

it("find_dead_code keeps a called template and its specialization alive", async () => {
  const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");
  const result = parseContent(
    await handler({ path: await writeSpecialization() })
  ) as DeadCodeResult;
  expect(result.dead_code).toEqual([]);
  expect(result.unreferenced_exports).toEqual([]);
  expect(result.summary.scan_complete).toBe(true);
});
