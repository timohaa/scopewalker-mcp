import { rm, writeFile, realpath, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { scratchDir, scratchFiles } from "../testUtils/scratchDir.js";
import { writeThresholdFixtures } from "../testUtils/thresholdFixtures.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CheckThresholdsResult } from "../types/index.js";
import { registerCheckThresholdsTool } from "./checkThresholds.js";

let testDir: string;
const handler = getToolHandler(registerCheckThresholdsTool, "check_thresholds");

beforeAll(async () => {
  testDir = await realpath(await mkdtemp(join(tmpdir(), "scopewalker-thresh-test-")));
  await writeThresholdFixtures(testDir);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("violation detection", () => {
  it("flags oversized files and functions", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as CheckThresholdsResult;

    // Both bigFunc.ts (325 lines) and anotherBig.ts (315 lines) exceed 300 line threshold
    expect(result.violations.oversized_files).toEqual([
      { path: "bigFunc.ts", lines: 325, exceeds_by: 25 },
      { path: "anotherBig.ts", lines: 315, exceeds_by: 15 },
    ]);
    // Each file holds one function over the 100-line default
    expect(result.violations.oversized_functions.map((f) => f.function_name)).toEqual([
      "oversizedFunction",
      "anotherOversizedFunction",
    ]);
    expect(result.summary.file_violations).toBe(2);
    expect(result.summary.function_violations).toBe(2);
  });

  it("returns errors from the line counter", async () => {
    vi.stubEnv("PATH", "");

    const response = await handler({ path: testDir });
    expect(response.isError).toBe(true);

    const errorPayload = parseContent(response) as { error: { code: string } };
    expect(errorPayload.error.code).toBe("TOOL_NOT_AVAILABLE");
  });

  it("checks hidden files only when include_hidden is set", async () => {
    const dir = await realpath(
      await scratchFiles({
        ".hidden.ts": "export const a = 1;\n",
        "visible.ts": "export const b = 1;\n",
      })
    );

    const hidden = parseContent(
      await handler({ path: dir, include_hidden: true })
    ) as CheckThresholdsResult;
    const visible = parseContent(await handler({ path: dir })) as CheckThresholdsResult;

    expect(hidden.summary.files_checked).toBe(2);
    expect(visible.summary.files_checked).toBe(1);
  });

  it.each([".TS", "ts"])("selects only TypeScript files with %s", async (extension) => {
    const response = await handler({ path: testDir, extensions: [extension] });
    const result = parseContent(response) as CheckThresholdsResult;
    expect(result.summary.files_checked).toBe(3);
    expect(result.summary.functions_checked).toBe(2);
  });

  it("flags an oversized file whose tokei language name differs from its extension", async () => {
    const dir = await realpath(
      await scratchFiles({
        "schema.proto": 'syntax = "proto3";\nmessage A {}\nmessage B {}\n',
        "other.ts": "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
      })
    );

    const response = await handler({ path: dir, extensions: [".proto"], max_file_lines: 2 });
    const result = parseContent(response) as CheckThresholdsResult;

    expect(result.summary.files_checked).toBe(1);
    expect(result.violations.oversized_files).toEqual([
      { path: "schema.proto", lines: 3, exceeds_by: 1 },
    ]);
  });
});

describe("function-pass skip reporting (M10)", () => {
  it("reports scan_complete=true and files_skipped=0 when nothing was dropped", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as CheckThresholdsResult;

    expect(result.summary.files_skipped).toBe(0);
    expect(result.summary.scan_complete).toBe(true);
  });

  it("reports files_skipped and scan_complete=false when the 1MB guard drops a file", async () => {
    // A single-function file over the 1MB AST size guard, so walkSourceFiles
    // silently drops it from the function pass (M10: this used to be invisible).
    // It lives in its own directory so it can't be mistaken for the shared
    // testDir's already-oversized bigFunc.ts / anotherBig.ts functions.
    const resolvedDir = await realpath(await scratchDir());
    await writeFile(
      join(resolvedDir, "huge.ts"),
      `export function big() {\n${"x".repeat(1024 * 1024 + 1)}\n}\n`
    );

    const response = await handler({ path: resolvedDir });
    const result = parseContent(response) as CheckThresholdsResult;

    expect(result.violations.oversized_functions).toHaveLength(0);
    expect(result.summary.files_skipped).toBe(1);
    expect(result.summary.scan_complete).toBe(false);
  });
});
