import { it, expect } from "vitest";
import { detectGrammar, detectLanguage } from "./treeSitter.js";

it.each([
  ["foo.ts", "typescript"],
  ["foo.tsx", "typescript"],
  ["foo.js", "javascript"],
  ["foo.jsx", "javascript"],
  ["foo.mjs", "javascript"],
  ["foo.cjs", "javascript"],
  ["foo.py", "python"],
  ["foo.go", "go"],
  ["foo.rs", "rust"],
  ["foo.java", "java"],
  ["foo.c", "c"],
  ["foo.h", "c"],
  ["foo.cpp", "cpp"],
  ["foo.cc", "cpp"],
  ["foo.hh", "cpp"],
  ["foo.hxx", "cpp"],
  ["foo.ipp", "cpp"],
  ["foo.inl", "cpp"],
  ["foo.tpp", "cpp"],
  ["foo.hpp", "cpp"],
  ["foo.rb", "ruby"],
  ["foo.xyz", null],
  ["foo.md", null],
  ["foo.json", null],
])("detectLanguage(%s) returns %s", (file, expected) => {
  expect(detectLanguage(file)).toBe(expected);
});

it.each(["class Foo final", "class [[deprecated]] Foo", "class Foo [[attr]]"])(
  "selects the C++ grammar for %s in a .h file",
  (prefix) => {
    expect(detectGrammar("api.h", prefix + " {};")).toBe("cpp");
  }
);
