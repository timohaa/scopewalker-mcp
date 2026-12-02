import type * as NodePath from "node:path";
import { expect, it, vi } from "vitest";
import { fileReports } from "./tokei.js";

// Runs the adapter against Windows path rules on any host.
vi.mock("node:path", async () => {
  const { win32 } = await vi.importActual<typeof NodePath>("node:path");
  return { ...win32, default: win32 };
});

it("reports paths below the scan root with forward slashes on Windows", () => {
  const stats = { blanks: 0, code: 1, comments: 0 };
  const data = {
    TypeScript: {
      ...stats,
      reports: [{ name: "C:\\repo\\src\\tools\\a.ts", stats }],
    },
  };

  expect(Array.from(fileReports(data, "C:\\repo"), (report) => report.path)).toEqual([
    "src/tools/a.ts",
  ]);
});
