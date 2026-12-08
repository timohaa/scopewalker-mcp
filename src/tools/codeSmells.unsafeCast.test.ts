import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CodeSmellsResult } from "../types/index.js";
import { registerCodeSmellsTool } from "./codeSmells.js";

const handler = getToolHandler(registerCodeSmellsTool, "get_code_smells");
it.each([
  [
    "angle-bracket and mixed double assertions",
    "angle.ts",
    "const a = <T><unknown>x;\nconst b = <T>(x as unknown);\nconst c = (<any>x) as T;\nconst d = <T><string>x;",
    [1, 2, 3],
  ],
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
  const path = join(await scratchDir(), file);
  await writeFile(path, code);

  const result = parseContent(await handler({ path, types: ["unsafe_cast"] })) as CodeSmellsResult;

  expect(result.files.flatMap((f) => f.smells.map((smell) => smell.line))).toEqual(lines);
  expect(result.summary.by_type.unsafe_cast).toBe(lines.length);
});

it.each([
  ["includes text when requested", true, "const x = foo as unknown as Bar;"],
  ["redacts text by default", undefined, "<redacted>"],
])("get_code_smells %s for unsafe_cast", async (_label, includeText, expected) => {
  const path = join(await scratchDir(), "cast_text.ts");
  await writeFile(path, "const x = foo as unknown as Bar;\n");

  const result = parseContent(
    await handler({
      path,
      types: ["unsafe_cast"],
      ...(includeText === undefined ? {} : { include_text: includeText }),
    })
  ) as CodeSmellsResult;

  expect(result.files[0]?.smells[0]?.text).toBe(expected);
});

it.each(["ts", "tsx"])("reports independent unsafe casts in %s", async (ext) => {
  const path = join(await scratchDir(), "chains." + ext);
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
