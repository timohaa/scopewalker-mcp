import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler } from "../testUtils/toolTestHarness.js";
import type { ToolContext } from "../utils/clientRoots.js";
import { registerCheckThresholdsTool } from "./checkThresholds.js";
import { registerCodeInventoryTool } from "./codeInventory.js";
import { registerCodeSmellsTool } from "./codeSmells.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";
import { registerDeadCodeTool } from "./deadCode.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";
import { registerFunctionsTool } from "./functions.js";
import { registerLineCountsTool } from "./lineCounts.js";
import { registerPropDrillingTool } from "./propDrilling.js";

// A cancelled request must never reach tokei, so a spawn here is a failure.
const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: spawnMock }));

const TOOLS: [string, (server: McpServer, context: ToolContext) => void][] = [
  ["check_thresholds", registerCheckThresholdsTool],
  ["get_code_inventory", registerCodeInventoryTool],
  ["get_code_smells", registerCodeSmellsTool],
  ["get_complexity_metrics", registerComplexityMetricsTool],
  ["find_dead_code", registerDeadCodeTool],
  ["get_documentation_coverage", registerDocumentationCoverageTool],
  ["get_functions", registerFunctionsTool],
  ["get_line_counts", registerLineCountsTool],
  ["get_prop_drilling", registerPropDrillingTool],
];

describe("a cancelled tool request", () => {
  // Each row must fail on its own spawn, not inherit an earlier tool's call.
  beforeEach(() => {
    spawnMock.mockClear();
  });

  it.each(TOOLS)("stops %s with the cancellation reason", async (name, register) => {
    const dir = await scratchFiles({ "a.ts": "export function a(): void {}\n" });
    const handler = getToolHandler(register, name);
    const controller = new AbortController();
    const reason = new Error(`cancelled ${name}`);
    controller.abort(reason);

    await expect(handler({ path: dir }, { signal: controller.signal })).rejects.toBe(reason);
    expect(spawnMock).not.toHaveBeenCalled();
  });
});
