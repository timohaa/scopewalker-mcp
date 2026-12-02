import { mkdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../testUtils/scratchDir.js";
import { DEFAULT_IGNORE_PATTERNS, findFiles } from "./glob.js";
import { analyze } from "./tokei.js";

/**
 * Tokei has no un-ignore rule, so `!pattern` excludes must be resolved by the
 * adapter. These pin that a negated pattern selects the same files for tokei as
 * it does for `findFiles`.
 */

/** Writes a small tree with nested and default-ignored files. */
async function writeTree(): Promise<string> {
  const root = await realpath(await scratchDir());
  for (const dir of ["sub", "dist"]) await mkdir(join(root, dir));
  for (const file of ["keep.ts", "drop.ts", "sub/keep.ts", "sub/drop.ts", "dist/keep.ts"]) {
    await writeFile(join(root, file), "export const value = 1;\n");
  }
  return root;
}

/** Lists the files tokei reported, relative to the scan root and sorted. */
async function reported(root: string, exclude: string[]): Promise<string[]> {
  const result = await analyze(root, { isDirectory: true, exclude });
  if (!result.success) throw new Error(JSON.stringify(result.error));
  return Object.values(result.data)
    .flatMap((language) => language.reports.map((report) => report.name.slice(root.length + 1)))
    .sort();
}

it.each([
  [
    ["*.ts", "!keep.ts"],
    ["keep.ts", "sub/keep.ts"],
  ],
  [["*.ts", "!/keep.ts"], ["keep.ts"]],
  // A later pattern wins, so the negation is overridden again.
  [["!keep.ts", "*.ts"], []],
  // A file cannot be re-included once its directory is excluded.
  [["sub/", "!sub/keep.ts", "drop.ts"], ["keep.ts"]],
])("resolves negated excludes %j as findFiles does", async (patterns, expected) => {
  const root = await writeTree();
  const exclude = [...DEFAULT_IGNORE_PATTERNS, ...patterns];

  expect(await reported(root, exclude)).toEqual(expected);
  expect(await findFiles({ cwd: root, ignorePatterns: patterns })).toEqual(expected);
});

it("keeps the default excludes closed to a caller negation", async () => {
  const root = await writeTree();
  const patterns = ["!dist/", "!dist/keep.ts", "drop.ts"];
  const expected = ["keep.ts", "sub/keep.ts"];

  expect(await reported(root, [...DEFAULT_IGNORE_PATTERNS, ...patterns])).toEqual(expected);
  expect(await findFiles({ cwd: root, ignorePatterns: patterns })).toEqual(expected);
});
