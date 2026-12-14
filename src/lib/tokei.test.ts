import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, rm, writeFile, realpath, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, relative } from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { scratchDir } from "../testUtils/scratchDir.js";
import { DEFAULT_IGNORE_PATTERNS } from "./glob.js";
import type { TokeiOutput } from "./tokei.js";
import { analyze } from "./tokei.js";

let testDir: string;

/** Flattens all per-file report names across languages ("Total" carries no reports). */
function reportNames(data: TokeiOutput): string[] {
  return Object.values(data).flatMap((lang) => lang.reports.map((report) => report.name));
}

beforeAll(async () => {
  const tempPath = await mkdtemp(join(tmpdir(), "scopewalker-tokei-test-"));
  testDir = await realpath(tempPath);

  await writeFile(join(testDir, "component.tsx"), "export const App = () => <div />;\n");
  await writeFile(join(testDir, "widget.jsx"), "export const Widget = () => <span />;\n");
  await writeFile(join(testDir, "util.ts"), "export const x: number = 1;\n");
  await writeFile(join(testDir, "main.zig"), "pub fn main() void {}\n");
  await writeFile(join(testDir, "schema.proto"), 'syntax = "proto3";\n');
  await writeFile(join(testDir, "gui.pyw"), "print(1)\n");
  await writeFile(join(testDir, "build.gradle.kts"), "plugins {}\n");
  await writeFile(join(testDir, ".hidden.ts"), "export const hidden = 1;\n");
  await mkdir(join(testDir, "dist"));
  await mkdir(join(testDir, "vendor"));
  await writeFile(join(testDir, "dist", "bundle.ts"), "export const bundle = 1;\n");
  await writeFile(join(testDir, "vendor", "lib.ts"), "export const lib = 1;\n");
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("analyze - extension filtering", () => {
  it.each([
    ["tsx", "TSX", "component.tsx"],
    ["jsx", "JSX", "widget.jsx"],
    ["zig", "Zig", "main.zig"],
    // Extensions whose tokei language name differs from the extension itself.
    ["proto", "Protocol Buffers", "schema.proto"],
    ["pyw", "Python", "gui.pyw"],
    ["kts", "Kotlin", "build.gradle.kts"],
  ])("counts only %s files, under tokei's %s language", async (extension, language, file) => {
    const result = await analyze(testDir, { isDirectory: true, extensions: [extension] });
    if (!result.success) throw new Error(JSON.stringify(result.error));
    expect(reportNames(result.data)).toEqual([join(testDir, file)]);
    expect(result.data[language]?.reports).toHaveLength(1);
  });

  it("returns an empty result for an unrecognized extension instead of all languages", async () => {
    const result = await analyze(testDir, { isDirectory: true, extensions: ["nosuchlang"] });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(reportNames(result.data)).toHaveLength(0);
    }
  });
});

describe("analyze - hidden files and exclude patterns", () => {
  it("counts hidden files only when includeHidden is set", async () => {
    const withHidden = await analyze(testDir, {
      isDirectory: true,
      extensions: ["ts"],
      includeHidden: true,
    });
    const withoutHidden = await analyze(testDir, { isDirectory: true, extensions: ["ts"] });
    expect(withHidden.success).toBe(true);
    expect(withoutHidden.success).toBe(true);
    if (withHidden.success && withoutHidden.success) {
      expect(reportNames(withHidden.data).some((name) => name.endsWith(".hidden.ts"))).toBe(true);
      expect(reportNames(withoutHidden.data).some((name) => name.endsWith(".hidden.ts"))).toBe(
        false
      );
    }
  });

  it("drops files under every exclude pattern", async () => {
    const all = await analyze(testDir, { isDirectory: true, extensions: ["ts"] });
    const filtered = await analyze(testDir, {
      isDirectory: true,
      extensions: ["ts"],
      exclude: ["dist", "vendor"],
    });
    expect(all.success).toBe(true);
    expect(filtered.success).toBe(true);
    if (all.success && filtered.success) {
      expect(reportNames(all.data).sort()).toEqual([
        join(testDir, "dist/bundle.ts"),
        join(testDir, "util.ts"),
        join(testDir, "vendor/lib.ts"),
      ]);
      expect(reportNames(filtered.data)).toEqual([join(testDir, "util.ts")]);
    }
  });
});

it.each(["repo", "build/repo"])("anchors excludes to the scan root at %s", async (location) => {
  const root = join(await realpath(await scratchDir()), location);
  for (const dir of ["src", "src/tools", "other/src/tools", "vendor"]) {
    await mkdir(join(root, dir), { recursive: true });
    await copyFile(join(testDir, "util.ts"), join(root, dir, "file.ts"));
  }
  const result = await analyze(root, {
    isDirectory: true,
    exclude: [...DEFAULT_IGNORE_PATTERNS, "src/tools"],
  });
  expect(result.success).toBe(true);
  if (result.success) {
    expect(reportNames(result.data).sort()).toEqual([
      join(root, "other/src/tools/file.ts"),
      join(root, "src/file.ts"),
    ]);
  }
});

it.each([[[""]], [["   "]], [["", "dist"]]])(
  "treats blank exclude patterns %j as matching nothing",
  async (exclude) => {
    const result = await analyze(testDir, { isDirectory: true, extensions: ["ts"], exclude });
    if (!result.success) throw new Error(JSON.stringify(result.error));
    expect(reportNames(result.data)).toContain(join(testDir, "util.ts"));
    expect(reportNames(result.data)).toContain(join(testDir, "vendor/lib.ts"));
  }
);

it("identifies a missing scan directory", async () => {
  const path = join(testDir, "missing");
  expect(await analyze(path, { isDirectory: true })).toMatchObject({
    success: false,
    error: { error: { code: "PATH_NOT_FOUND", path } },
  });
});

it("resolves relative PATH entries from the server working directory", async () => {
  const directories = (process.env.PATH ?? "").split(delimiter);
  vi.stubEnv("PATH", directories.map((dir) => relative(process.cwd(), dir)).join(delimiter));
  try {
    const result = await analyze(join(testDir, "util.ts"), { isDirectory: false });
    expect(result).toMatchObject({
      success: true,
      data: { TypeScript: { reports: [{ name: join(testDir, "util.ts") }] } },
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

/** Finds the installed tokei binary so a test can place a copy elsewhere. */
function installedTokei(): string {
  const name = process.platform === "win32" ? "tokei.exe" : "tokei";
  const found = (process.env.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, name))
    .find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error("tokei is not installed");
  return found;
}

it("does not run a tokei binary from the working directory for an empty PATH segment", async () => {
  const dir = await realpath(await scratchDir());
  const name = process.platform === "win32" ? "tokei.exe" : "tokei";
  await copyFile(installedTokei(), join(dir, name));
  await chmod(join(dir, name), 0o755);
  vi.stubEnv("PATH", ["", join(dir, "absent"), ""].join(delimiter));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  try {
    expect(await analyze(join(testDir, "util.ts"), { isDirectory: false })).toMatchObject({
      success: false,
      error: { error: { code: "TOOL_NOT_AVAILABLE" } },
    });
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});

it("passes leading-hyphen patterns and extensions as literal option values", async () => {
  const dir = await realpath(await scratchDir());
  await writeFile(join(dir, "-drop.js"), "const hidden = true;\n");
  await writeFile(join(dir, "keep.js"), "const visible = true;\n");
  await writeFile(join(dir, "other.cjs"), "const sibling = true;\n");
  const kept = await analyze(dir, {
    isDirectory: true,
    extensions: [".JS"],
    exclude: ["-drop.js"],
  });
  if (!kept.success) throw new Error(JSON.stringify(kept.error));
  expect(reportNames(kept.data)).toEqual([join(dir, "keep.js")]);
  const empty = await analyze(dir, { isDirectory: true, extensions: ["-unknown"] });
  if (!empty.success) throw new Error(JSON.stringify(empty.error));
  expect(reportNames(empty.data)).toEqual([]);
});
