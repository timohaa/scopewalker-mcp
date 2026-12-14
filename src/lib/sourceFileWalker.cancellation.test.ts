import { readFile } from "node:fs/promises";
import type * as fsModule from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { walkSourceFiles } from "./sourceFileWalker.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof fsModule>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

describe("walkSourceFiles cancellation", () => {
  it("stops before reading the next file once the signal fires", async () => {
    const dir = await scratchFiles({
      "a.ts": "export function a(): void {}\n",
      "b.ts": "export function b(): void {}\n",
    });
    const controller = new AbortController();
    const reason = new Error("cancelled mid-scan");
    const seen: string[] = [];
    vi.mocked(readFile).mockClear();

    /** Walks both files, cancelling the request as soon as the first one arrives. */
    const walk = async (): Promise<void> => {
      for await (const file of walkSourceFiles({
        filePaths: ["a.ts", "b.ts"],
        basePath: dir,
        isDirectory: true,
        signal: controller.signal,
      })) {
        seen.push(file.relativePath);
        controller.abort(reason);
      }
    };

    await expect(walk()).rejects.toBe(reason);
    expect(seen).toEqual(["a.ts"]);
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it("rejects a cancelled scan even when it has no files", async () => {
    const controller = new AbortController();
    const reason = new Error("cancelled before start");
    controller.abort(reason);

    const walk = walkSourceFiles({
      filePaths: [],
      basePath: "/",
      isDirectory: true,
      signal: controller.signal,
    });

    await expect(walk.next()).rejects.toBe(reason);
  });
});
