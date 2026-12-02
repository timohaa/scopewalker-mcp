import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CodeSmellsResult } from "../types/index.js";
import { registerCodeSmellsTool } from "./codeSmells.js";

const handler = getToolHandler(registerCodeSmellsTool, "get_code_smells");
let testDir: string;

beforeAll(async () => {
  testDir = await mkdtemp(join(tmpdir(), "scopewalker-smells-unsafe-test-"));
});

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true });
});

it.each([
  [
    "each 'as unknown as' chain",
    "unsafe_casts.ts",
    `interface Foo { x: number }\ninterface Bar { y: string }\n\nfunction convert(foo: Foo): Bar {\n  return foo as unknown as Bar;\n}\n\nconst value = someObj as unknown as SomeType;\n`,
    [5, 8],
  ],
  [
    "an 'as any as' chain",
    "any_casts.ts",
    `function unsafeCast(x: string): number {\n  return x as any as number;\n}\n`,
    [2],
  ],
  [
    "no 'as' chain whose inner type is neither unknown nor any",
    "array_type_cast.ts",
    `const x = foo as string[] as Bar;\n`,
    [],
  ],
  [
    "a chain whose intermediate type is parenthesized, but no parenthesized union",
    "parenthesized_casts.ts",
    `const a = x as (unknown) as string;\nconst b = x as ((any)) as T;\nconst c = x as (unknown | null) as T;\nconst d = x as (/* why */ unknown) as T;\n`,
    [1, 2, 4],
  ],
  [
    "no simple as expression",
    "safe_casts.ts",
    `interface Animal { name: string }\ninterface Dog extends Animal { breed: string }\n\nconst dog: Dog = { name: "Rex", breed: "German Shepherd" };\nconst animal = dog as Animal; // This is a safe upcast\nconst str = "hello" as string; // Simple assertion\n`,
    [],
  ],
])("get_code_smells reports %s as unsafe_cast", async (_case, file, code, lines) => {
  const path = join(testDir, file);
  await writeFile(path, code);

  const result = parseContent(await handler({ path, types: ["unsafe_cast"] })) as CodeSmellsResult;

  expect(result.files.flatMap((f) => f.smells.map((smell) => smell.line))).toEqual(lines);
  expect(result.summary.by_type.unsafe_cast).toBe(lines.length);
});

describe("get_code_smells - unsafe_cast detection - text handling", () => {
  it("includes text when requested", async () => {
    await writeFile(
      join(testDir, "cast_with_text.ts"),
      `const x = foo as unknown as Bar;
`
    );

    const response = await handler({
      path: join(testDir, "cast_with_text.ts"),
      types: ["unsafe_cast"],
      include_text: true,
    });
    const result = parseContent(response) as CodeSmellsResult;

    expect(result.files[0]?.smells[0]?.text).toContain("as unknown as");
  });

  it("redacts text by default", async () => {
    await writeFile(
      join(testDir, "cast_redacted.ts"),
      `const x = foo as unknown as Bar;
`
    );

    const response = await handler({
      path: join(testDir, "cast_redacted.ts"),
      types: ["unsafe_cast"],
    });
    const result = parseContent(response) as CodeSmellsResult;

    expect(result.files[0]?.smells[0]?.text).toBe("<redacted>");
  });
});

it.each(["ts", "tsx"])("reports independent unsafe casts in %s", async (ext) => {
  const path = join(testDir, "chains." + ext);
  await writeFile(
    path,
    [
      "foo(x as unknown as A) as unknown as B;",
      "((/* explanation */ x as any)) as B;",
      "x as any as unknown as T;",
      "x as Unknown as A;",
      "x as Any as A;",
    ].join("\n")
  );
  const result = parseContent(await handler({ path, types: ["unsafe_cast"] })) as CodeSmellsResult;
  expect(result.files[0]?.smells.map((s) => s.line)).toEqual([1, 1, 2, 3]);
  expect(result.summary.by_type.unsafe_cast).toBe(4);
});
