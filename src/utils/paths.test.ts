import { stat, realpath, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import type * as fsModule from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { validatePath } from "./paths.js";

vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof fsModule>("node:fs/promises");
  return {
    ...actual,
    stat: vi.fn(actual.stat),
    realpath: vi.fn(actual.realpath),
  };
});

afterEach(() => {
  vi.clearAllMocks();
  delete process.env.SCOPEWALKER_ALLOWED_ROOTS;
});

describe("validatePath", () => {
  it("returns valid result for existing file", async () => {
    const result = await validatePath("./package.json");
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.isDirectory).toBe(false);
      expect(result.resolvedPath).toBe(resolve("./package.json"));
    }
  });

  it("returns valid result for existing directory", async () => {
    const result = await validatePath("./src");
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.isDirectory).toBe(true);
    }
  });

  it("returns error for non-existent path", async () => {
    const result = await validatePath("./nonexistent-path-12345");
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.error.code).toBe("PATH_NOT_FOUND");
    }
  });

  it("returns permission error for inaccessible paths", async () => {
    const fakePath = resolve("./restricted-path");
    vi.mocked(realpath).mockResolvedValueOnce(fakePath);
    vi.mocked(stat).mockRejectedValueOnce(
      Object.assign(new Error("no access"), { code: "EACCES" })
    );

    const result = await validatePath("./restricted-path");
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("returns an I/O error for unexpected failures", async () => {
    const fakePath = resolve("./error-path");
    vi.mocked(realpath).mockResolvedValueOnce(fakePath);
    vi.mocked(stat).mockRejectedValueOnce(new Error("unexpected failure"));

    const result = await validatePath("./error-path");
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.error.code).toBe("IO_ERROR");
      expect(result.error.error).not.toHaveProperty("errno");
    }
  });

  it("names the errno code of an unexpected filesystem failure", async () => {
    vi.mocked(realpath).mockRejectedValueOnce(
      Object.assign(new Error("too many links"), { code: "ELOOP" })
    );

    const result = await validatePath("./loop-path");
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.error.code).toBe("IO_ERROR");
      expect(result.error.error).toHaveProperty("errno", "ELOOP");
    }
  });
});

it("respects the filesystem's case handling for an allowed root", async () => {
  const parent = await mkdtemp(join(tmpdir(), "scopewalker-case-"));
  try {
    const base = await realpath(parent);
    const project = join(base, "Project");
    const configured = join(base, "project");
    await mkdir(project);
    await mkdir(configured, { recursive: true });
    const separateRoots = (await readdir(base)).includes("project");
    const expectedRoot = separateRoots ? configured : project;
    await writeFile(join(expectedRoot, "child.txt"), "data");
    process.env.SCOPEWALKER_ALLOWED_ROOTS = configured;

    expect(await validatePath(configured)).toMatchObject({
      valid: true,
      resolvedPath: expectedRoot,
      allowedRoot: expectedRoot,
    });
    expect(await validatePath(join(configured, "child.txt"))).toMatchObject({
      valid: true,
      resolvedPath: join(expectedRoot, "child.txt"),
    });
    expect(await validatePath(project)).toMatchObject(
      separateRoots
        ? { valid: false, error: { error: { code: "PERMISSION_DENIED" } } }
        : { valid: true, resolvedPath: project, allowedRoot: project }
    );
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

describe("validatePath - SCOPEWALKER_ALLOWED_ROOTS", () => {
  it("rejects paths outside the configured allowed roots", async () => {
    process.env.SCOPEWALKER_ALLOWED_ROOTS = resolve("./src");

    const result = await validatePath("./package.json");
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("accepts paths inside the configured allowed roots", async () => {
    process.env.SCOPEWALKER_ALLOWED_ROOTS = resolve("./src");

    const result = await validatePath("./src/index.ts");
    expect(result.valid).toBe(true);
  });

  it("accepts entries literally named with a '..' prefix inside an allowed root", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "scopewalker-paths-dotdot-"));
    try {
      const dotDotFile = join(tempRoot, "..foo");
      await writeFile(dotDotFile, "data");
      process.env.SCOPEWALKER_ALLOWED_ROOTS = tempRoot;

      const result = await validatePath(dotDotFile);
      expect(result.valid).toBe(true);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("still rejects the parent directory of an allowed root", async () => {
    const tempParent = await mkdtemp(join(tmpdir(), "scopewalker-paths-parent-"));
    const tempRoot = join(tempParent, "root");
    await mkdir(tempRoot, { recursive: true });
    try {
      process.env.SCOPEWALKER_ALLOWED_ROOTS = tempRoot;

      const result = await validatePath(tempParent);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.error.code).toBe("PERMISSION_DENIED");
      }
    } finally {
      await rm(tempParent, { recursive: true, force: true });
    }
  });

  it("parses comma-separated roots, trimming whitespace and dropping empty entries", async () => {
    // Second root is a temp dir, not ./dist — dist is a build artifact and is
    // absent in a fresh checkout (CI runs tests before build).
    const tempRoot = await mkdtemp(join(tmpdir(), "scopewalker-paths-multi-"));
    try {
      process.env.SCOPEWALKER_ALLOWED_ROOTS = ` ${resolve("./src")} , ,${tempRoot} `;

      const srcResult = await validatePath("./src/index.ts");
      expect(srcResult.valid).toBe(true);

      const tempResult = await validatePath(tempRoot);
      expect(tempResult.valid).toBe(true);

      const outsideResult = await validatePath("./package.json");
      expect(outsideResult.valid).toBe(false);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});

describe("validatePath - client roots", () => {
  it("confines paths to the client's roots when the env var is unset", async () => {
    const clientRoots = [resolve("./src")];

    const inside = await validatePath("./src/index.ts", clientRoots);
    expect(inside.valid).toBe(true);

    // The working directory is allowed by default, but not once the client names its roots.
    const outside = await validatePath("./package.json", clientRoots);
    expect(outside.valid).toBe(false);
    if (!outside.valid) {
      expect(outside.error.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("ignores client roots when SCOPEWALKER_ALLOWED_ROOTS is set", async () => {
    process.env.SCOPEWALKER_ALLOWED_ROOTS = resolve("./src");

    const result = await validatePath("./src/index.ts", [tmpdir()]);
    expect(result.valid).toBe(true);
  });

  it("falls back to the default roots for an empty client list", async () => {
    const result = await validatePath("./package.json", []);
    expect(result.valid).toBe(true);
  });
});

describe("validatePath - missing allowed roots", () => {
  it("retains missing configured roots without restoring default access", async () => {
    const missingRoot = resolve("./nonexistent-root-12345");
    process.env.SCOPEWALKER_ALLOWED_ROOTS = missingRoot;

    expect(await validatePath("./package.json")).toMatchObject({
      valid: false,
      error: { error: { code: "PERMISSION_DENIED", allowed_roots: [missingRoot] } },
    });
  });

  it("accepts an existing root alongside a missing client root", async () => {
    const roots = [resolve("./nonexistent-root-12345"), resolve("./src")];

    expect(await validatePath("./src/index.ts", roots)).toMatchObject({
      valid: true,
      isDirectory: false,
    });
    expect(await validatePath("./package.json", roots)).toMatchObject({
      valid: false,
      error: { error: { code: "PERMISSION_DENIED" } },
    });
  });
});

it("requires an explicit path for the current directory", async () => {
  expect(await validatePath("")).toMatchObject({
    valid: false,
    error: { error: { code: "PATH_NOT_FOUND" } },
  });
  expect(await validatePath(".")).toMatchObject({ valid: true, resolvedPath: await realpath(".") });
});
