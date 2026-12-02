import { describe, it, expect } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeItem, DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Scans the given files as one directory and returns the parsed result. */
async function scan(files: Record<string, string>): Promise<DeadCodeResult> {
  const response = await handler({ path: await scratchFiles(files), limit: 100 });
  return parseContent(response) as DeadCodeResult;
}

/** Scans the given files and returns dead code plus unreferenced exports. */
async function findingsOf(files: Record<string, string>): Promise<DeadCodeItem[]> {
  const result = await scan(files);
  return [...result.dead_code, ...result.unreferenced_exports];
}

const UNUSED_OVERLOADS = `export const marker = 1;

function unused(a: string): void;
function unused(a: number): void;
function unused(a: unknown): void {
  void a;
}
`;

describe("find_dead_code - overloaded TypeScript functions", () => {
  it("reports an unreferenced overloaded function once, at its implementation", async () => {
    const result = await scan({ "subject.ts": UNUSED_OVERLOADS });

    expect(result.dead_code).toEqual([
      { file: "subject.ts", line: 5, type: "function", name: "unused" },
    ]);
  });

  it("reports an unreferenced exported overloaded function as an unreferenced export", async () => {
    const result = await scan({
      "subject.ts": `export function shown(value: string): string;
export function shown(value: number): string;
export function shown(value: unknown): string {
  return String(value);
}
`,
    });

    expect(result.unreferenced_exports).toEqual([
      { file: "subject.ts", line: 3, type: "function", name: "shown" },
    ]);
    expect(result.dead_code).toEqual([]);
  });

  it("does not report an overloaded function that the same file calls", async () => {
    const findings = await findingsOf({
      "subject.ts": `${UNUSED_OVERLOADS}\nunused("text");\n`,
    });

    expect(findings.map((item) => item.name)).toEqual(["marker"]);
  });

  it("does not report an exported overloaded function that another file imports", async () => {
    const findings = await findingsOf({
      "subject.ts": `export function shown(value: string): string;
export function shown(value: number): string;
export function shown(value: unknown): string {
  return String(value);
}
`,
      "caller.ts": `import { shown } from "./subject";\n\nshown(1);\n`,
    });

    expect(findings).toEqual([]);
  });

  it("does not report an overloaded generator that is only passed by name", async () => {
    const findings = await findingsOf({
      "subject.ts": `export const marker = 1;

function* walk(a: string): Generator<string>;
function* walk(a: number): Generator<string>;
function* walk(a: unknown): Generator<string> {
  yield String(a);
}

export const walker = walk;
`,
    });

    expect(findings.map((item) => item.name).sort()).toEqual(["marker", "walker"]);
  });

  it("keeps a function alive when a signature in another body shares its name", async () => {
    const findings = await findingsOf({
      "subject.ts": `export const marker = 1;

function helper(): void {}

export function outer(): void {
  function helper(a: string): void;
}
`,
    });

    expect(findings.some((item) => item.name === "helper")).toBe(false);
  });

  it("never reports ambient overloads, with or without a use", async () => {
    const findings = await findingsOf({
      "subject.ts": `export const marker = 1;

declare function provided(): void;
declare function provided(flag: boolean): void;
`,
    });

    expect(findings.map((item) => item.name)).toEqual(["marker"]);
  });
});

/** Wraps overloaded members in an exported class that calls only \`open\`. */
function classWith(members: string, extra = ""): string {
  return `export class Store {
${members}
  open(): void {${extra}}
}
`;
}

const PRIVATE_OVERLOADS = `  private pick(a: string): void;
  private pick(a: number): void;
  private pick(a: unknown): void {
    void a;
  }
`;

describe("find_dead_code - overloaded TypeScript methods", () => {
  it("reports an unreferenced private overloaded method once, at its implementation", async () => {
    const result = await scan({ "subject.ts": classWith(PRIVATE_OVERLOADS) });

    expect(result.dead_code).toEqual([
      { file: "subject.ts", line: 4, type: "method", name: "pick" },
    ]);
  });

  it("reports an unreferenced #private overloaded method once", async () => {
    const result = await scan({
      "subject.ts": classWith(`  #pick(a: string): void;
  #pick(a: number): void;
  #pick(a: unknown): void {
    void a;
  }
`),
    });

    expect(result.dead_code).toEqual([
      { file: "subject.ts", line: 4, type: "method", name: "#pick" },
    ]);
  });

  it("does not report a private overloaded method that the class calls", async () => {
    const result = await scan({
      "subject.ts": classWith(PRIVATE_OVERLOADS, ' this.pick("text"); '),
    });

    expect(result.dead_code).toEqual([]);
  });

  it("keeps a private method alive when only another class declares its signature", async () => {
    const result = await scan({
      "subject.ts": `${classWith("  private pick(a: unknown): void { void a; }\n")}
export abstract class Other {
  pick(a: string): void;
}
`,
    });

    expect(result.dead_code).toEqual([]);
  });
});
