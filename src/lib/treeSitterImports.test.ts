import { describe, it, expect } from "vitest";
import { countImports } from "./treeSitterImports.js";

describe("countImports", () => {
  it("counts each Java import declaration once", async () => {
    const code = `import java.util.List;
import java.util.*;
import static java.util.Collections.emptyList;

class Example {}`;

    expect(await countImports(code, "java")).toBe(3);
  });

  it("counts individual Go imports in a grouped declaration", async () => {
    const code = `package main

import (
    "fmt"
    "os"
)`;

    expect(await countImports(code, "go")).toBe(2);
  });

  it("counts Go imports in single-line declarations", async () => {
    const code = `package main

import "fmt"
import "os"`;

    expect(await countImports(code, "go")).toBe(2);
  });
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
