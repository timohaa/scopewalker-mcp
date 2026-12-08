import { expect, it } from "vitest";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import type { SupportedLanguage } from "../types/index.js";
import { extractParameterNames } from "./propDrillingParamNames.js";

/**
 * Per-grammar branch coverage for extractParameterNames.
 *
 * propDrillingHelpers.test.ts covers the common TS/Python/Go/Java/Rust shapes;
 * these cover the branches it leaves untested — Python splats, the C/C++/Ruby
 * node types, and the identifier-scan fallback.
 *
 * Several are regression guards for defects where this module's private copy of
 * the parameter-list lookup had drifted from the one in complexityMetrics: Go
 * methods yielded their receiver, and C/C++ yielded nothing at all. Both now
 * share src/lib/parameterList.ts.
 */

const PY = "function_definition";
const C_FN = "function_definition";

const CASES: [string, SupportedLanguage, string, string, string[]][] = [
  [
    "omits blank Go parameters",
    "go",
    "package a\nfunc f(_ int, _ string) {}",
    "function_declaration",
    [],
  ],
  ["omits Python *args and **kwargs", "python", `def m(a, *args, **kwargs):\n    pass`, PY, ["a"]],
  [
    "omits the bare * separator but keeps what follows",
    "python",
    `def m(a, *, b):\n    pass`,
    PY,
    ["a", "b"],
  ],
  ["omits cls as the first Python parameter", "python", `def m(cls, a):\n    pass`, PY, ["a"]],
  [
    "keeps a Python self that is not first",
    "python",
    `def m(a, self):\n    pass`,
    PY,
    ["a", "self"],
  ],
  // Only the very first child can be the receiver, so `self` after *args is a
  // real parameter. Regression guard: the receiver flag must clear on skipped
  // children too.
  [
    "keeps a Python self that follows a skipped splat",
    "python",
    `def m(*args, self):\n    pass`,
    PY,
    ["self"],
  ],
  [
    "ignores the bare positional-only separator (/)",
    "python",
    `def m(a, /, b):\n    pass`,
    PY,
    ["a", "b"],
  ],
  // An annotated splat (`*args: int`) parses as typed_parameter wrapping
  // list_splat_pattern/dictionary_splat_pattern, so the identifier is nested
  // one level deeper than pushPythonParamName's direct-child search looks.
  [
    "drops typed Python splats",
    "python",
    `def m(*args: int, **kwargs: str, x: int):\n    pass`,
    PY,
    ["x"],
  ],
  // C/C++ nest parameter_list inside function_declarator, and one declarator per
  // level of indirection, so both the list lookup and the name lookup have to
  // recurse. These previously returned [] for every C/C++ function.
  ["reads C names from declarators", "c", `int f(int a, char *b) { return a; }`, C_FN, ["a", "b"]],
  [
    "reads C names through nested pointer declarators",
    "c",
    `void g(int x, int *y, char **z) {}`,
    C_FN,
    ["x", "y", "z"],
  ],
  ["reads a C array parameter name", "c", `void h(int arr[], int n) {}`, C_FN, ["arr", "n"]],
  [
    "reads a C function-pointer parameter name",
    "c",
    `void k(void (*cb)(int), int n) {}`,
    C_FN,
    ["cb", "n"],
  ],
  [
    "reads C++ names",
    "cpp",
    `int add(int left, int right) { return left + right; }`,
    C_FN,
    ["left", "right"],
  ],
  [
    "reads C++ reference and double-pointer names",
    "cpp",
    `void m(const std::string &s, int **pp) {}`,
    C_FN,
    ["s", "pp"],
  ],
  // A bare `int` parameter_declaration has no `declarator` field.
  ["skips a C parameter with no declared name", "c", `void f(int, int b) {}`, C_FN, ["b"]],
  // `void (*)(int)` nests declarators with no identifier at the end of the chain.
  [
    "skips an unnamed C function-pointer parameter",
    "c",
    `void k(void (*)(int), int n) {}`,
    C_FN,
    ["n"],
  ],
  ["reads Ruby method parameter names", "ruby", `def m(a, b)\n  a\nend`, "method", ["a", "b"]],
  // A method_declaration carries two parameter_list children: the receiver comes
  // first positionally, so only the named `parameters` field separates them.
  // This previously returned ["p"].
  [
    "reads a Go method's parameters, not its receiver",
    "go",
    `package m\nfunc (p *Point) Move(dx, dy int) {}`,
    "method_declaration",
    ["dx", "dy"],
  ],
  [
    "reads decorated and modified TS parameters",
    "typescript",
    "class C { constructor(@Inject x: string, private y: number) {} }",
    "method_definition",
    ["x", "y"],
  ],
  [
    "reads only declared C++ names",
    "cpp",
    "void f(int* p = defaultPtr, int* = fallback) {}",
    C_FN,
    ["p"],
  ],
  // `_` binds no identifier node at all, so the identifier scan finds nothing.
  ["finds no name for a Rust wildcard parameter", "rust", `fn f(_: i32) {}`, "function_item", []],
  // spread_parameter nests the name inside a variable_declarator.
  [
    "reads a Java varargs parameter",
    "java",
    `class C { void f(int... a) {} }`,
    "method_declaration",
    ["a"],
  ],
  // `Outer Outer.this` names the enclosing instance. Its qualifier is an
  // identifier child, which used to be reported as a parameter called Outer.
  [
    "omits a qualified Java receiver parameter",
    "java",
    `class Outer { class Inner { void m(Outer Outer.this, int a) {} } }`,
    "method_declaration",
    ["a"],
  ],
  [
    "reads a C++ variadic pack name",
    "cpp",
    `template<typename... Ts> void f(Ts... rest, int a) {}`,
    C_FN,
    ["rest", "a"],
  ],
  [
    "reads every name a Rust destructured parameter binds",
    "rust",
    `fn f((a, b): (i32, i32), Point { x, y: z }: Point, &r: &i32, mut w: i32) {}`,
    "function_item",
    ["a", "b", "x", "z", "r", "w"],
  ],
  // The variant a pattern matches against is a path, not a binding.
  [
    "omits the variant a Rust parameter pattern matches",
    "rust",
    `fn f(Wrapper(inner): Wrapper) {}`,
    "function_item",
    ["inner"],
  ],
  [
    "reads every name a Ruby destructured parameter binds",
    "ruby",
    `def f((a, (b, *c)), d)\n  a\nend`,
    "method",
    ["a", "b", "c", "d"],
  ],
  [
    "reads the single bare arrow parameter",
    "typescript",
    `const f = x => x;`,
    "arrow_function",
    ["x"],
  ],
  // `#define GGML_RESTRICT __restrict` leaves the macro unexpanded, so the parser
  // ends the declaration at it and recovers the real name in an ERROR sibling.
  // Taking the declarator's identifier made GGML_RESTRICT the second most
  // threaded "parameter" across llama.cpp.
  [
    "takes the declared C name, not an unexpanded macro",
    "c",
    `void alpha(float * MYRESTRICT s, const float * MYRESTRICT x) { beta(s, x); }`,
    C_FN,
    ["s", "x"],
  ],
  [
    "reads C parameters qualified by real restrict keywords",
    "c",
    `void alpha(float * restrict s, const float * __restrict x) {}`,
    C_FN,
    ["s", "x"],
  ],
];

it.each(CASES)("extractParameterNames %s", async (_case, language, code, nodeType, expected) => {
  const fn = await firstNodeOfType(code, language, nodeType);
  expect(extractParameterNames(fn, language)).toEqual(expected);
});

it.each(["javascript", "typescript"] as const)(
  "extractParameterNames reads nested bindings and defaults in %s",
  async (language) => {
    const fn = await firstNodeOfType(
      "function f({ a: { b = other }, ...rest } = {}, [c = other, ...tail]) {}",
      language,
      "function_declaration"
    );
    expect(extractParameterNames(fn, language)).toEqual(["b", "rest", "c", "tail"]);
  }
);
