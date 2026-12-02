import { it, expect } from "vitest";
import { countImports } from "./treeSitterImports.js";

it.each([
  [
    "each Java import declaration once",
    "java",
    `import java.util.List;\nimport java.util.*;\nimport static java.util.Collections.emptyList;\n\nclass Example {}`,
    3,
  ],
  [
    "individual Go imports in a grouped declaration",
    "go",
    `package main\n\nimport (\n    "fmt"\n    "os"\n)`,
    2,
  ],
  ["Go imports in single-line declarations", "go", `package main\n\nimport "fmt"\nimport "os"`, 2],
] as const)("counts %s", async (_case, language, code, expected) => {
  expect(await countImports(code, language)).toBe(expected);
});

it.each([
  ["require.nil?", 0],
  ["self.require(:x)", 0],
  ["Params.require(:x)", 0],
  ['require("json").nil?', 1],
  ["require_relative 'helper'", 1],
])("counts Ruby imports in %s", async (code, expected) => {
  expect(await countImports(code, "ruby")).toBe(expected);
});

it("counts a Python future statement once", async () => {
  expect(
    await countImports(
      'from __future__ import annotations, division\nimport os\n"import sys"',
      "python"
    )
  ).toBe(2);
});
