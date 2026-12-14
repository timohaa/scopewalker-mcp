import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Parser from "tree-sitter";
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import type * as TreeSitterModule from "../lib/treeSitter.js";
import { scratchDir, scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { SupportedLanguage } from "../types/index.js";
import type { PropDrillingResult } from "../types/propDrilling.js";
import { registerPropDrillingTool } from "./propDrilling.js";

// A file containing this marker simulates a parse-time throw, so tests can verify
// that one unparsable file is skipped instead of aborting the whole scan.
vi.mock("../lib/treeSitter.js", async (importOriginal) => {
  const actual = await importOriginal<typeof TreeSitterModule>();
  /** Throws for sources containing the BOOM marker; otherwise delegates to the real parser. */
  const parseCode = async (
    code: string,
    language: SupportedLanguage
  ): Promise<Parser.Tree | null> => {
    if (code.includes("// BOOM")) {
      throw new Error("Simulated parse failure");
    }
    return actual.parseCode(code, language);
  };
  return { ...actual, parseCode: vi.fn(parseCode) };
});

const handler = getToolHandler(registerPropDrillingTool, "get_prop_drilling");
let testDir: string;

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-propdrilling-test-"));

  // React-style prop drilling chain: Page → Layout → Sidebar → UserMenu
  await writeFile(
    join(testDir, "Page.tsx"),
    `export function Page({ userId }: { userId: string }) {
  return <Layout userId={userId} />;
}
`
  );

  await writeFile(
    join(testDir, "Layout.tsx"),
    `export function Layout({ userId }: { userId: string }) {
  return <Sidebar userId={userId} />;
}
`
  );

  await writeFile(
    join(testDir, "Sidebar.tsx"),
    `export function Sidebar({ userId }: { userId: string }) {
  return <UserMenu userId={userId} />;
}
`
  );

  await writeFile(
    join(testDir, "UserMenu.tsx"),
    `export function UserMenu({ userId }: { userId: string }) {
  return <span>{userId}</span>;
}
`
  );

  // Plain TS function chain
  await writeFile(
    join(testDir, "utils.ts"),
    `export function processRequest(token: string) {
  return validateToken(token);
}

export function validateToken(token: string) {
  return checkAuth(token);
}

export function checkAuth(token: string) {
  return token.length > 0;
}
`
  );
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

describe("core functionality", () => {
  it("detects prop drilling across TSX components", async () => {
    const response = await handler({ path: testDir, min_occurrences: 3 });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.is_directory).toBe(true);
    expect(result.summary.files_analyzed).toBe(5);

    const userId = result.threaded_parameters.find((p) => p.name === "userId");
    expect(userId?.occurrences).toBe(4);
    expect(userId?.forwarding_evidence).toBe(3);
  });

  it("detects parameter threading in plain TS functions", async () => {
    const response = await handler({ path: testDir, min_occurrences: 3 });
    const result = parseContent(response) as PropDrillingResult;

    const token = result.threaded_parameters.find((p) => p.name === "token");
    expect(token?.occurrences).toBe(3);
    expect(token?.forwarding_evidence).toBe(2);
  });
});

describe("filtering", () => {
  it("applies min_occurrences threshold", async () => {
    const response = await handler({ path: testDir, min_occurrences: 5 });
    const result = parseContent(response) as PropDrillingResult;

    // Nothing should have 5+ occurrences
    expect(result.threaded_parameters.length).toBe(0);
    expect(result.summary.threaded_parameters_found).toBe(0);
  });

  it("applies exclude_common filter", async () => {
    const dir = await scratchFiles({
      "common1.ts": `function a(id: string) { return b(id); }`,
      "common2.ts": `function c(id: string) { return d(id); }`,
      "common3.ts": `function e(id: string) { return f(id); }`,
    });

    const withCommon = await handler({ path: dir, min_occurrences: 3 });
    const resultWith = parseContent(withCommon) as PropDrillingResult;
    const idWith = resultWith.threaded_parameters.find((p) => p.name === "id");

    const withoutCommon = await handler({
      path: dir,
      min_occurrences: 3,
      exclude_common: true,
    });
    const resultWithout = parseContent(withoutCommon) as PropDrillingResult;
    const idWithout = resultWithout.threaded_parameters.find((p) => p.name === "id");

    // With common names, "id" should appear; without, it should be filtered
    expect(idWith?.occurrences).toBe(3);
    expect(idWithout).toBeUndefined();
  });

  it("applies limit parameter", async () => {
    const unlimited = await handler({ path: testDir, min_occurrences: 3 });
    const totalFound = (parseContent(unlimited) as PropDrillingResult).summary
      .threaded_parameters_found;
    expect(totalFound).toBe(2);

    const response = await handler({ path: testDir, min_occurrences: 3, limit: 1 });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.threaded_parameters).toHaveLength(1);
    // Summary reflects the full result set, not the limited slice
    expect(result.summary.threaded_parameters_found).toBe(totalFound);
  });
});

describe("summary_only mode", () => {
  it("returns empty threaded_parameters but populated summary", async () => {
    const response = await handler({
      path: testDir,
      min_occurrences: 3,
      summary_only: true,
    });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.threaded_parameters).toEqual([]);
    expect(response.structuredContent).toHaveProperty("_meta.item_count", 0);
    const limited = await handler({ path: testDir, limit: 1, min_occurrences: 3 });
    expect(limited.structuredContent).toMatchObject({
      _meta: { item_count: 1 },
      summary: result.summary,
    });
    expect(result.summary.threaded_parameters_found).toBe(2);
    expect(result.summary.files_analyzed).toBe(5);
  });
});

describe("path handling", () => {
  it("analyzes only the given file when the path is a file", async () => {
    const response = await handler({ path: join(testDir, "utils.ts") });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.is_directory).toBe(false);
    expect(result.summary.files_analyzed).toBe(1);
  });

  it("rejects a nonexistent path with PATH_NOT_FOUND", async () => {
    const response = await handler({ path: "/nonexistent/path/to/file.ts" });

    expect(response.isError).toBe(true);
    const failure = parseContent(response) as { error: { code: string } };
    expect(failure.error.code).toBe("PATH_NOT_FOUND");
  });
});

describe("edge cases", () => {
  it("reports no threaded parameters for an empty directory", async () => {
    const emptyDir = await scratchDir();

    const response = await handler({ path: emptyDir });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.summary.files_analyzed).toBe(0);
    expect(result.threaded_parameters).toEqual([]);
    expect(result.summary.threaded_parameters_found).toBe(0);
  });

  it("counts only successfully analyzed files in files_analyzed", async () => {
    const mixedDir = await scratchFiles({
      "code.ts": `function a(x: string) { return b(x); }`,
      "notes.txt": `not source code`,
    });

    const response = await handler({ path: mixedDir });
    const result = parseContent(response) as PropDrillingResult;

    // notes.txt has no supported language, so it must not count as analyzed
    expect(result.summary.files_analyzed).toBe(1);
  });

  it("counts destructured props threaded through each component", async () => {
    const destructuredDir = await scratchFiles({
      "A.tsx": `function A({ sessionId, locale }: Props) { return B(sessionId, locale); }`,
      "B.tsx": `function B({ sessionId, locale }: Props) { return C(sessionId, locale); }`,
      "C.tsx": `function C({ sessionId, locale }: Props) { return sessionId + locale; }`,
    });

    const response = await handler({ path: destructuredDir, min_occurrences: 3 });
    const result = parseContent(response) as PropDrillingResult;

    const sessionId = result.threaded_parameters.find((p) => p.name === "sessionId");
    expect(sessionId?.occurrences).toBe(3);

    const locale = result.threaded_parameters.find((p) => p.name === "locale");
    expect(locale?.occurrences).toBe(3);
  });
});

describe("get_prop_drilling - request limits", () => {
  it("analyzes at most max_files files", async () => {
    const response = await handler({ path: testDir, max_files: 1 });
    const result = parseContent(response) as PropDrillingResult;

    expect(result.summary.files_analyzed).toBe(1);
  });
});

describe("get_prop_drilling - resilience", () => {
  it("skips a file that throws during parsing and still reports the rest", async () => {
    const boomDir = await scratchFiles({
      "boom.ts": `// BOOM\nfunction shouldBeSkipped(x: string) { return x; }\n`,
      "ok.ts": `function processRequest(token: string) { return token; }\n`,
    });

    const response = await handler({ path: boomDir });
    expect(response.isError).toBeFalsy();

    const result = parseContent(response) as PropDrillingResult;
    expect(result.summary.files_analyzed).toBe(1);
  });
});
