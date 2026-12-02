import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { ComplexityMetricsResult } from "../types/index.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";
import { rollUpFunctionMetrics } from "./complexityMetricsFunctions.js";

/**
 * A file under the 1 MB size guard can still hold more measurements than V8
 * accepts as call arguments, so maxima must not be computed by spreading.
 */

const handler = getToolHandler(registerComplexityMetricsTool, "get_complexity_metrics");

// Parsing and walking a file this dense takes seconds, so the default 5 s limit is too tight.
it("reports a file with more nesting measurements than V8 accepts as arguments", async () => {
  // Every block around the `if` records one measurement: 20 per line, 130,000 in all.
  const line = `${"{".repeat(20)}if (a);${"}".repeat(20)}\n`;
  const dir = await scratchFiles({ "dense.js": line.repeat(6_500) });

  const response = await handler({ path: dir });
  const result = parseContent(response) as ComplexityMetricsResult;

  expect(result.files.map((file) => file.path)).toEqual(["dense.js"]);
  expect(result.files[0]?.metrics).toMatchObject({ max_nesting_depth: 1, avg_nesting_depth: 1 });
  expect(result.summary.files_analyzed).toBe(1);
}, 30_000);

it("rolls up more functions than V8 accepts as arguments", () => {
  const functions = Array.from({ length: 200_000 }, (_, index) => ({
    name: "f",
    line: index + 1,
    cyclomatic: index === 150_000 ? 7 : 1,
    cognitive: index === 150_001 ? 9 : 0,
    nesting: 0,
    parameters: 0,
  }));

  expect(rollUpFunctionMetrics(functions)).toMatchObject({
    function_count: 200_000,
    max_cyclomatic_complexity: 7,
    max_cognitive_complexity: 9,
  });
});
