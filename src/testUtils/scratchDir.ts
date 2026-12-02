import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

/**
 * Creates a unique empty directory for the current test and removes it when the
 * test finishes, so files one test writes never leak into another test's scan.
 */
export async function scratchDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "scopewalker-scratch-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes the given files into a fresh scratch directory and returns its path. */
export async function scratchFiles(files: Record<string, string>): Promise<string> {
  const dir = await scratchDir();
  for (const [name, source] of Object.entries(files)) {
    await writeFile(join(dir, name), source);
  }
  return dir;
}
