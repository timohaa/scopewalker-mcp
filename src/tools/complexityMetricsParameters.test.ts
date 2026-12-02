import { expect, it } from "vitest";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import type { SupportedLanguage } from "../types/index.js";
import { countParameters } from "./complexityMetricsParameters.js";
import { extractParameterNames } from "./propDrillingParamNames.js";

/**
 * Characterization tests pinning countParameters' per-grammar arity rules.
 *
 * The tool-level suites only assert file-wide max_parameters, which cannot
 * distinguish "counted the receiver" from "counted a splat". These call the
 * function directly so a refactor that changes one grammar's rule fails here.
 */

it("returns null for a node that is not a function", async () => {
  const node = await firstNodeOfType(`const x = 1;`, "typescript", "variable_declarator");
  expect(countParameters(node, "typescript")).toBeNull();
});

const ARITY_CASES: [string, SupportedLanguage, string, string, number][] = [
  [
    "skips self as the first Python parameter",
    "python",
    `def m(self, a, b):\n    pass`,
    "function_definition",
    2,
  ],
  [
    "skips cls as the first Python parameter",
    "python",
    `def m(cls, a):\n    pass`,
    "function_definition",
    1,
  ],
  [
    "counts a Python self that is not first",
    "python",
    `def m(a, self):\n    pass`,
    "function_definition",
    2,
  ],
  [
    "excludes Python *args and **kwargs",
    "python",
    `def m(a, *args, **kwargs):\n    pass`,
    "function_definition",
    1,
  ],
  [
    "excludes the bare * keyword-only separator",
    "python",
    `def m(a, *, b):\n    pass`,
    "function_definition",
    2,
  ],
  // Regression guard for the unconditional isFirst reset: `self` here follows
  // *args, so it is a real parameter and must not be dropped as a receiver.
  [
    "counts a Python self that follows a skipped splat",
    "python",
    `def m(*args, self):\n    pass`,
    "function_definition",
    1,
  ],
  [
    "counts typed and defaulted Python parameters",
    "python",
    `def m(a: int, b: str = "x", c=3):\n    pass`,
    "function_definition",
    3,
  ],
  [
    "expands a Go grouped declaration into one count per name",
    "go",
    `func f(a, b, c int) {}`,
    "function_declaration",
    3,
  ],
  [
    "counts each unnamed Go parameter as one",
    "go",
    `func f(int, string) {}`,
    "function_declaration",
    2,
  ],
  // The receiver is its own parameter_list; the named `parameters` field is
  // what keeps a positional scan from matching it first.
  [
    "ignores the receiver on a Go method declaration",
    "go",
    `func (p *Point) Move(dx, dy int) {}`,
    "method_declaration",
    2,
  ],
  ["returns 0 for a parameterless Go function", "go", `func f() {}`, "function_declaration", 0],
  [
    "counts TypeScript required, optional and rest parameters",
    "typescript",
    `function f(a: string, b?: number, ...rest: unknown[]): void {}`,
    "function_declaration",
    3,
  ],
  [
    "counts an unparenthesized single-parameter arrow",
    "javascript",
    `const f = x => x + 1;`,
    "arrow_function",
    1,
  ],
  [
    "counts a parenthesized zero-parameter arrow",
    "javascript",
    `const f = () => 1;`,
    "arrow_function",
    0,
  ],
  // The docs exclude the receiver in Python and Go; Rust used to count it, so
  // the same method reported one parameter more than its Go or Python twin.
  [
    "counts Rust parameters excluding the self receiver node",
    "rust",
    `impl S { fn m(&self, a: u32, b: u32) -> u32 { a } }`,
    "function_item",
    2,
  ],
  [
    "excludes a typed Rust receiver",
    "rust",
    `impl S { fn m(self: Box<Self>, a: u32) -> u32 { a } }`,
    "function_item",
    1,
  ],
  [
    "excludes a mutable typed Rust receiver",
    "rust",
    `impl S { fn m(mut self: Rc<Self>, a: u32, b: u32) -> u32 { a } }`,
    "function_item",
    2,
  ],
  [
    "counts Java method parameters",
    "java",
    `class C { void m(String a, int b) {} }`,
    "method_declaration",
    2,
  ],
  [
    "counts C parameters nested inside the function declarator",
    "c",
    `int f(int a, char *b) { return a; }`,
    "function_definition",
    2,
  ],
  [
    "counts C++ parameters behind a pointer return type",
    "cpp",
    `void *alloc(int size, int flags) { return 0; }`,
    "function_definition",
    2,
  ],
  ["counts Ruby method parameters", "ruby", `def m(a, b)\n  a\nend`, "method", 2],
];

it.each(ARITY_CASES)("%s", async (_case, language, code, nodeType, expected) => {
  const fn = await firstNodeOfType(code, language, nodeType);
  expect(countParameters(fn, language)).toBe(expected);
});

it.each([
  "int& f(int a, int b)",
  "int (f)(int a, int b)",
  "int f(int a, int b) [[deprecated]]",
  "int (*f(int a, int b))(int x)",
])("uses the declared function parameters for %s", async (signature) => {
  const fn = await firstNodeOfType(signature + " { return a; }", "cpp", "function_definition");
  expect(countParameters(fn, "cpp")).toBe(2);
  expect(extractParameterNames(fn, "cpp")).toEqual(["a", "b"]);
});

it.each([
  ["python", "def f(\n # first\n cls: T, /, x=1, *args: T, **kw: T): pass", "function_definition"],
  ["typescript", "function* f(this: T, /*c*/ x: number) {}", "generator_function_declaration"],
  ["javascript", "const f = function*(/*c*/ x) {}", "generator_function"],
  ["java", "class A {void f(A this, /*c*/ int x){}}", "method_declaration"],
  ["java", "class A {A(/*c*/ int x){}}", "constructor_declaration"],
  ["rust", "fn f(/*c*/ x: i32) {}", "function_item"],
  ["go", "package p\nfunc f(/*c*/ x int) {}", "function_declaration"],
  ["ruby", "def f(\n #c\n x)\nend", "method"],
  ["c", "void f(/*c*/ void *x) {}", "function_definition"],
  ["cpp", "void f(/*c*/ void *x) {}", "function_definition"],
] as const)("counts the single argument in %s %s", async (language, source, type) => {
  const node = await firstNodeOfType(source, language, type);
  expect(countParameters(node, language)).toBe(1);
  if (language === "python") expect(extractParameterNames(node, language)).toEqual(["x"]);
});

it.each(["c", "cpp"] as const)("recognizes a void parameter list in %s", async (language) => {
  const node = await firstNodeOfType("void f(/*c*/void) {}", language, "function_definition");
  expect(countParameters(node, language)).toBe(0);
});
