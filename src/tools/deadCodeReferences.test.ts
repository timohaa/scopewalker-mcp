import { describe, it, expect } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";
import { countOccurrences, tokenize } from "./deadCodeReferences.js";

/** Parses code and tallies its token occurrences, throwing if the grammar fails to load. */
async function countIn(code: string, language: SupportedLanguage): Promise<Map<string, number>> {
  const tree = await parseCode(code, language);
  if (tree === null) throw new Error("Failed to parse code");

  const counts = new Map<string, number>();
  countOccurrences(tree.rootNode, counts, language);
  return counts;
}

it.each([
  ["a unicode identifier as one token", "café", ["café"]],
  ["a $-prefixed name as one token", "$foo", ["$foo"]],
  ["every word from quoted text", '"hello world"', ["hello", "world"]],
  ["nothing in text with no identifier-shaped characters", "+-*/();,.", []],
])("tokenize keeps %s", (_case, text, expected) => {
  expect(tokenize(text)).toEqual(expected);
});

describe("deadCodeReferences - countOccurrences", () => {
  it.each([
    ["a unicode identifier end to end", "const café = 1;\n", "typescript", "café"],
    ["a $-prefixed identifier end to end", "const $foo = 1;\n", "typescript", "$foo"],
    ["the content of a string literal", 'const x = "hello";\n', "typescript", "hello"],
    [
      "the symbol named by a Go //export directive",
      "package sample\n\n//export someName\nfunc other() {}\n",
      "go",
      "someName",
    ],
    [
      "the symbol named by a Go //go:linkname directive",
      "package sample\n\n//go:linkname localName importpath.Symbol\nfunc other() {}\n",
      "go",
      "localName",
    ],
  ] as const)("counts %s", async (_label, code, language, token) => {
    const counts = await countIn(code, language);
    expect(counts.get(token)).toBe(1);
  });

  it.each([
    [
      "a name that appears only in a TypeScript comment",
      "// mentionMe\nfunction other() {}\n",
      "typescript",
      "mentionMe",
    ],
    [
      "an ordinary Go comment as a directive",
      "package sample\n\n// mentionedOnly is unused\nfunc other() {}\n",
      "go",
      "mentionedOnly",
    ],
  ] as const)("does not count %s", async (_label, code, language, ignored) => {
    const counts = await countIn(code, language);
    expect(counts.get("other")).toBe(1);
    expect(counts.get(ignored)).toBeUndefined();
  });
});
