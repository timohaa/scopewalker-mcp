import { chmod, mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { scratchDir } from "../testUtils/scratchDir.js";
import { findFiles } from "./glob.js";

const fixturesDir = resolve(import.meta.dirname, "../__fixtures__");

describe("glob - findFiles", () => {
  it("finds every file in a directory, sorted", async () => {
    const files = await findFiles({ cwd: fixturesDir });
    expect(files).toEqual(["sample.go", "sample.py", "sample.ts"]);
  });

  // M11: an upper-case filter must match a lower-case extension.
  it.each([".ts", ".TS"])("filters by extension %s case-insensitively", async (extension) => {
    const files = await findFiles({ cwd: fixturesDir, extensions: [extension] });
    expect(files).toEqual(["sample.ts"]);
  });

  it("respects ignore patterns", async () => {
    const files = await findFiles({
      cwd: fixturesDir,
      ignorePatterns: ["*.py"],
    });
    expect(files).toEqual(["sample.go", "sample.ts"]);
  });

  it("normalizes simple directory names in ignore patterns", async () => {
    // Use the src directory which has subdirectories like tools, utils
    const srcDir = resolve(import.meta.dirname, "..");
    const withTools = await findFiles({ cwd: srcDir });
    const withoutTools = await findFiles({
      cwd: srcDir,
      ignorePatterns: ["tools"],
    });

    // Should have fewer files when tools is excluded
    expect(withTools.some((f) => f.startsWith("tools/"))).toBe(true);
    expect(withoutTools.some((f) => f.startsWith("tools/"))).toBe(false);
    expect(withoutTools.length).toBeLessThan(withTools.length);
  });
});

describe("glob - symlink confinement", () => {
  let tempDir: string;
  let root: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "glob-symlink-"));
    root = join(tempDir, "root");

    await mkdir(join(tempDir, "outside"), { recursive: true });
    await writeFile(join(tempDir, "outside", "secret.ts"), "// secret\n");

    await mkdir(join(root, "sub"), { recursive: true });
    await writeFile(join(root, "real.ts"), "// real\n");

    // Symlink to a file outside the scanned root.
    await symlink(join("..", "outside", "secret.ts"), join(root, "leak.ts"));
    // Symlink to a directory outside the scanned root.
    await symlink(join("..", "outside"), join(root, "leakdir"));
    // Symlink cycling back to the parent directory.
    await symlink("..", join(root, "sub", "cycle"));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("excludes symlinked files and directories and terminates on a symlink cycle", async () => {
    await expect(findFiles({ cwd: root })).resolves.toEqual(["real.ts"]);
  });

  it("drops an extension entry that would escape the scanned root and keeps the valid ones", async () => {
    const files = await findFiles({ cwd: root, extensions: ["ts", "../../outside/*"] });
    expect(files).toEqual(["real.ts"]);
  });

  it.each([["ts,../../outside/*"], ["}{"], ["}{", "*"]])(
    "matches no file when every extension entry is invalid: %j",
    async (...extensions) => {
      expect(await findFiles({ cwd: root, extensions })).toEqual([]);
    }
  );
});

it("inherits scoped repository ignores and prunes excluded directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "glob-rules-"));
  try {
    await writeFile(join(root, ".git"), "gitdir: ../worktree\n");
    await writeFile(
      join(root, ".gitignore"),
      "*.ts\n!keep.ts\n/sub/generated/\n/sub/ancestor.go\n"
    );
    for (const dir of ["sub/generated", "peer"]) await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, "sub/.gitignore"), "!local.ts\n/drop.go\n");
    for (const name of [
      "keep.ts",
      "sub/local.ts",
      "peer/local.ts",
      "sub/drop.go",
      "peer/drop.go",
      "sub/generated/keep.ts",
      "sub/ancestor.go",
    ])
      await writeFile(join(root, name), "");
    expect(await findFiles({ cwd: root })).toEqual(["keep.ts", "peer/drop.go", "sub/local.ts"]);
    const cwd = join(root, "sub");
    expect(await findFiles({ cwd, allowedRoot: root })).toEqual(["local.ts"]);
    expect(await findFiles({ cwd, allowedRoot: root, ignorePatterns: ["!drop.go"] })).toEqual([
      "drop.go",
      "local.ts",
    ]);
    expect(await findFiles({ cwd, allowedRoot: cwd })).toEqual([
      "ancestor.go",
      "generated/keep.ts",
      "local.ts",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("visits directories reopened by nested rules without following linked ignore files", async () => {
  const root = await mkdtemp(join(tmpdir(), "glob-reinclude-"));
  try {
    await mkdir(join(root, "src/cache"), { recursive: true });
    await writeFile(join(root, ".gitignore"), "cache/\n");
    await writeFile(join(root, "src/.gitignore"), "!cache/\n");
    await writeFile(join(root, "src/cache/file.ts"), "");
    await writeFile(join(root, "external.rules"), "*.ts\n");
    await symlink(join(root, "external.rules"), join(root, "src/cache/.gitignore"));
    expect(await findFiles({ cwd: root, extensions: ["ts"] })).toEqual(["src/cache/file.ts"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("skips an unreadable directory and keeps its readable siblings", async () => {
  const root = await scratchDir();
  const locked = join(root, "locked");
  await mkdir(locked);
  await writeFile(join(locked, "unreachable.ts"), "");
  await writeFile(join(root, "open.ts"), "");
  await chmod(locked, 0o000);
  try {
    expect(await findFiles({ cwd: root })).toEqual(["open.ts"]);
  } finally {
    // Restores access so the scratch directory can be removed.
    await chmod(locked, 0o700);
  }
});

it("matches default and caller ignore patterns case-sensitively", async () => {
  const root = await scratchDir();
  for (const dir of ["Out", "Build", "dist"]) {
    await mkdir(join(root, dir));
    await writeFile(join(root, dir, "file.ts"), "");
  }
  await writeFile(join(root, "Foo.ts"), "");
  await writeFile(join(root, "bar.ts"), "");
  expect(await findFiles({ cwd: root, ignorePatterns: ["foo.ts", "Bar.ts"] })).toEqual([
    "Build/file.ts",
    "Foo.ts",
    "Out/file.ts",
    "bar.ts",
  ]);
});
