import { rm, writeFile, realpath, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { scratchDir } from "../testUtils/scratchDir.js";
import { writeThresholdFixtures } from "../testUtils/thresholdFixtures.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CheckThresholdsResult } from "../types/index.js";
import { registerCheckThresholdsTool } from "./checkThresholds.js";

let testDir: string;
const handler = getToolHandler(registerCheckThresholdsTool, "check_thresholds");

beforeAll(async () => {
  testDir = await realpath(await mkdtemp(join(tmpdir(), "scopewalker-thresh-limits-test-")));
  await writeThresholdFixtures(testDir);
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("single-file path handling", () => {
  it("checks file and function sizes of a single file path", async () => {
    const response = await handler({ path: join(testDir, "bigFunc.ts") });
    const result = parseContent(response) as CheckThresholdsResult;

    expect(result.violations.oversized_files).toHaveLength(1);
    expect(result.violations.oversized_functions).toHaveLength(1);
    expect(result.summary.files_checked).toBe(1);
  });

  it("reports the skip when the scanned path is itself an oversized file", async () => {
    const hugeFilePath = join(await realpath(await scratchDir()), "huge.ts");
    await writeFile(hugeFilePath, `export function big() {\n${"x".repeat(1024 * 1024 + 1)}\n}\n`);

    const response = await handler({ path: hugeFilePath });
    const result = parseContent(response) as CheckThresholdsResult;

    expect(result.violations.oversized_functions).toHaveLength(0);
    expect(result.summary.files_skipped).toBe(1);
    expect(result.summary.scan_complete).toBe(false);
  });
});

describe("limits and unsupported files", () => {
  it("respects limit parameter for violations", async () => {
    const response = await handler({ path: testDir, limit: 1 });
    const result = parseContent(response) as CheckThresholdsResult;

    // Should only return 1 violation even though there are 2 oversized files
    expect(result.violations.oversized_files).toHaveLength(1);
    // The one returned should be the largest (bigFunc.ts with 325 lines)
    expect(result.violations.oversized_files[0]?.path).toBe("bigFunc.ts");
  });

  it("returns error for nonexistent path", async () => {
    const response = await handler({ path: join(testDir, "nonexistent-12345") });
    expect(response.isError).toBe(true);

    const errorPayload = parseContent(response) as { error: { code: string } };
    expect(errorPayload.error.code).toBe("PATH_NOT_FOUND");
  });

  it("caps scanned files with max_files", async () => {
    const full = await handler({ path: testDir });
    const fullResult = parseContent(full) as CheckThresholdsResult;

    const response = await handler({ path: testDir, max_files: 1 });
    const result = parseContent(response) as CheckThresholdsResult;

    // files_checked comes from tokei (unaffected by max_files); functions_checked
    // is scanned from the max_files-limited file list, so it drops.
    expect(result.summary.files_checked).toBe(fullResult.summary.files_checked);
    expect(result.summary.functions_checked).toBeLessThan(fullResult.summary.functions_checked);
  });

  it("counts an unsupported-language file's lines but not its functions", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as CheckThresholdsResult;

    // tokei counts data.txt alongside the three TypeScript files...
    expect(result.summary.files_checked).toBe(4);
    // ...but only the two TypeScript functions reach the function pass, and
    // data.txt is not reported as a skipped file either.
    expect(result.summary.functions_checked).toBe(2);
    expect(result.summary.files_skipped).toBe(0);
  });
});
