import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { findFiles } from "./glob.js";

const fixturesDir = resolve(import.meta.dirname, "../__fixtures__");

describe("glob - findFiles", () => {
  it("finds all files in a directory", async () => {
    const files = await findFiles({ cwd: fixturesDir });
    expect(files.length).toBeGreaterThan(0);
    expect(files).toContain("sample.ts");
    expect(files).toContain("sample.py");
    expect(files).toContain("sample.go");
  });

  it("filters by extension", async () => {
    const files = await findFiles({
      cwd: fixturesDir,
      extensions: [".ts"],
    });
    expect(files).toEqual(["sample.ts"]);
  });

  it("filters by extension case-insensitively (M11)", async () => {
    const files = await findFiles({
      cwd: fixturesDir,
      extensions: [".TS"],
    });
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

  it("returns sorted list", async () => {
    const files = await findFiles({ cwd: fixturesDir });
    expect(files).toEqual(["sample.go", "sample.py", "sample.ts"]);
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

  it("excludes symlinked files and directories", async () => {
    const files = await findFiles({ cwd: root });
    expect(files).toEqual(["real.ts"]);
  });

  it("does not hang or throw on a symlink cycle", async () => {
    await expect(findFiles({ cwd: root })).resolves.toEqual(["real.ts"]);
  });

  it("ignores extension entries that would escape the scanned root", async () => {
    const files = await findFiles({
      cwd: root,
      extensions: ["ts,../../outside/*"],
    });
    expect(files).toEqual(["real.ts"]);

    const unfilteredBehavior = await findFiles({ cwd: root, extensions: ["}{"] });
    expect(unfilteredBehavior).toEqual(["real.ts"]);
  });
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
