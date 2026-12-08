import type Parser from "tree-sitter";
import { expect, it } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";
import { detectForwardedParameters, extractParameterNames } from "./propDrillingHelpers.js";

/** Parses a fixture and returns the first function node of the requested type. */
async function parseFunction(
  language: SupportedLanguage,
  type: string,
  code: string
): Promise<Parser.SyntaxNode> {
  const fn = (await parseCode(code, language))?.rootNode.descendantsOfType(type)[0];
  if (!fn || fn.hasError) throw new Error(`Invalid ${language} fixture: ${code}`);
  return fn;
}

it.each([
  [
    "Go variadic slice forwarding",
    "go",
    "function_declaration",
    "package a\nfunc f(x []int){g(x...)}",
    ["x"],
  ],
  [
    "Python positional and keyword splat forwarding",
    "python",
    "function_definition",
    "def f(x,y): g(*x, **y)",
    ["x", "y"],
  ],
  [
    "Ruby splat and block forwarding",
    "ruby",
    "method",
    "def f(x,y,z); g(*x, **y, &z); end",
    ["x", "y", "z"],
  ],
  [
    "JS forwarding past a shadowing class expression name",
    "javascript",
    "function_declaration",
    "function f(x,y){const C=class x {m(){g(x,y)}}}",
    ["y"],
  ],
  [
    "TS chained member and shorthand object forwarding",
    "typescript",
    "function_declaration",
    "function f(x,y){g(x.user.id, {y});}",
    ["x", "y"],
  ],
  [
    "JS arrow forwarding inside an object literal",
    "javascript",
    "arrow_function",
    "const f=x=>g({key:x.user.id});",
    ["x"],
  ],
  [
    "Python keyword-argument forwarding",
    "python",
    "function_definition",
    "def f(x,y):\n g(key=x.user.id, x=y)",
    ["x", "y"],
  ],
  [
    "Ruby endless method and keyword forwarding",
    "ruby",
    "method",
    "def f(x,y) = g(x.user.id, key: y)",
    ["x", "y"],
  ],
  [
    "Go selector and address-of forwarding",
    "go",
    "function_declaration",
    "package a\nfunc f(x S,y int){g(x.user.id,&y)}",
    ["x", "y"],
  ],
  [
    "Rust field and borrow forwarding",
    "rust",
    "function_item",
    "fn f(x:S,y:i32){g(x.user.id,&y);}",
    ["x", "y"],
  ],
  [
    "Java constructor argument forwarding",
    "java",
    "constructor_declaration",
    "class A { A(S x,int y){g(x.user.id,y);} }",
    ["x", "y"],
  ],
  [
    "C pointer member and address-of forwarding",
    "c",
    "function_definition",
    "void f(S *x,int y){g(x->user.id,&y);}",
    ["x", "y"],
  ],
  [
    "C++ pointer member and address-of forwarding",
    "cpp",
    "function_definition",
    "void f(S *x,int y){g(x->user.id,&y);}",
    ["x", "y"],
  ],
  ["Ruby yield forwarding", "ruby", "method", "def f(x,y)\n yield(x)\n yield y\nend", ["x", "y"]],
  ["Ruby shorthand hash forwarding", "ruby", "method", "def f(x,y)\n g(x:, key: 1)\nend", ["x"]],
  [
    "TS non-null and as-assertion forwarding",
    "typescript",
    "function_declaration",
    "function f(x:A,y:A){g(x!, y as B)}",
    ["x", "y"],
  ],
  [
    "TS satisfies-expression forwarding",
    "typescript",
    "function_declaration",
    "function f(x:A,y:A){g(x satisfies B)}",
    ["x"],
  ],
  [
    "TS angle-bracket assertion forwarding",
    "typescript",
    "function_declaration",
    "function f(x:A,y:A){g(<B>x, <B>y.z)}",
    ["x", "y"],
  ],
  [
    "C++ parameter pack expansion forwarding",
    "cpp",
    "function_definition",
    "template<typename... T> void f(T... x,int y){g(x...);}",
    ["x"],
  ],
] as const)("tracks %s", async (_label, language, type, code, expected) => {
  const fn = await parseFunction(language, type, code);
  const names = extractParameterNames(fn, language);
  expect(detectForwardedParameters(fn, names, language).sort()).toEqual(expected);
});

it.each([
  ["const copy={...x}; [...x]; g(other.x,x+1)", []],
  ["g({...x}, [...y])", ["x", "y"]],
  ["g(...x)", ["x"]],
  ["() => g(x); y => g(y)", ["x"]],
  ["{ const {key:x}=other; g(x) } g(y)", ["y"]],
  ["{const x=1; g(x)} g(x)", ["x"]],
] as const)("attributes calls in %s", async (body, expected) => {
  const fn = await parseFunction(
    "javascript",
    "function_declaration",
    "function f(x,y){" + body + "}"
  );
  expect(detectForwardedParameters(fn, ["x", "y"], "javascript").sort()).toEqual(expected);
});

it.each([
  ["Rust let binding", "rust", "function_item", "fn f(x:i32){let x=2; g(x);}"],
  [
    "Go block short declaration",
    "go",
    "function_declaration",
    "package a\nfunc f(x int){ { x:=2; g(x) } }",
  ],
  ["C block declaration", "c", "function_definition", "void f(int x){ {int x=2; g(x);} }"],
  [
    "C++ block auto declaration",
    "cpp",
    "function_definition",
    "void f(int x){ {auto x=2; g(x);} }",
  ],
  [
    "Python inner assignment",
    "python",
    "function_definition",
    "def f(x):\n def inner():\n  x=2\n  g(x)",
  ],
  [
    "JS for-of binding",
    "javascript",
    "function_declaration",
    "function f(x){for(const x of xs)g(x)}",
  ],
  [
    "C++ lambda parameter",
    "cpp",
    "function_definition",
    "void f(int x){ auto l=[](int x){ g(x); }; }",
  ],
  [
    "C++ lambda init-capture",
    "cpp",
    "function_definition",
    "void f(int x){ auto l=[x=2](){ g(x); }; }",
  ],
  [
    "C++ local struct method parameter",
    "cpp",
    "function_definition",
    "void f(int x){ struct L { void m(int x){ g(x); } }; }",
  ],
  [
    "C++ local struct field",
    "cpp",
    "function_definition",
    "void f(int x){ struct L { int x; void m(){ g(x); } }; }",
  ],
  ["Rust closure tuple parameter", "rust", "function_item", "fn f(x:i32){ let c=|(x,y)| g(x); }"],
] as const)("excludes a parameter shadowed by a %s", async (_label, language, type, code) => {
  const fn = await parseFunction(language, type, code);
  expect(detectForwardedParameters(fn, ["x"], language)).toEqual([]);
});

it.each([
  [
    "a Go parameter redeclared in a grouped short declaration",
    "go",
    "function_declaration",
    "package a\nfunc f(x int){x,y:=1,2; g(x,y)}",
  ],
  [
    "a parameter captured by a C++ lambda that takes other parameters",
    "cpp",
    "function_definition",
    "void f(int x){ auto l=[&](int y){ g(x); }; }",
  ],
] as const)("retains %s", async (_label, language, type, code) => {
  const fn = await parseFunction(language, type, code);
  expect(detectForwardedParameters(fn, ["x"], language)).toEqual(["x"]);
});
