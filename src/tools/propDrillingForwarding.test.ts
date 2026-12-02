import { expect, it } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import { detectForwardedParameters, extractParameterNames } from "./propDrillingHelpers.js";

it.each([
  ["typescript", "function_declaration", "function f(x,y){g(x.user.id, {y});}", ["x", "y"]],
  ["javascript", "arrow_function", "const f=x=>g({key:x.user.id});", ["x"]],
  ["python", "function_definition", "def f(x,y):\n g(key=x.user.id, x=y)", ["x", "y"]],
  ["ruby", "method", "def f(x,y) = g(x.user.id, key: y)", ["x", "y"]],
  ["go", "function_declaration", "package a\nfunc f(x S,y int){g(x.user.id,&y)}", ["x", "y"]],
  ["rust", "function_item", "fn f(x:S,y:i32){g(x.user.id,&y);}", ["x", "y"]],
  ["java", "constructor_declaration", "class A { A(S x,int y){g(x.user.id,y);} }", ["x", "y"]],
  ["c", "function_definition", "void f(S *x,int y){g(x->user.id,&y);}", ["x", "y"]],
  ["cpp", "function_definition", "void f(S *x,int y){g(x->user.id,&y);}", ["x", "y"]],
  ["ruby", "method", "def f(x,y)\n yield(x)\n yield y\nend", ["x", "y"]],
  ["ruby", "method", "def f(x,y)\n g(x:, key: 1)\nend", ["x"]],
  ["typescript", "function_declaration", "function f(x:A,y:A){g(x!, y as B)}", ["x", "y"]],
  ["typescript", "function_declaration", "function f(x:A,y:A){g(x satisfies B)}", ["x"]],
  ["typescript", "function_declaration", "function f(x:A,y:A){g(<B>x, <B>y.z)}", ["x", "y"]],
  ["cpp", "function_definition", "template<typename... T> void f(T... x,int y){g(x...);}", ["x"]],
] as const)("tracks forwarded values in %s", async (language, type, code, expected) => {
  const fn = (await parseCode(code, language))?.rootNode.descendantsOfType(type)[0];
  if (!fn || fn.hasError) throw Error("Invalid function fixture");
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
  const fn = (
    await parseCode("function f(x,y){" + body + "}", "javascript")
  )?.rootNode.descendantsOfType("function_declaration")[0];
  if (!fn || fn.hasError) throw Error("Invalid function fixture");
  expect(detectForwardedParameters(fn, ["x", "y"], "javascript").sort()).toEqual(expected);
});

it.each([
  ["rust", "function_item", "fn f(x:i32){let x=2; g(x);}"],
  ["go", "function_declaration", "package a\nfunc f(x int){ { x:=2; g(x) } }"],
  ["c", "function_definition", "void f(int x){ {int x=2; g(x);} }"],
  ["cpp", "function_definition", "void f(int x){ {auto x=2; g(x);} }"],
  ["python", "function_definition", "def f(x):\n def inner():\n  x=2\n  g(x)"],
  ["javascript", "function_declaration", "function f(x){for(const x of xs)g(x)}"],
  ["cpp", "function_definition", "void f(int x){ auto l=[](int x){ g(x); }; }"],
  ["cpp", "function_definition", "void f(int x){ auto l=[x=2](){ g(x); }; }"],
  ["cpp", "function_definition", "void f(int x){ struct L { void m(int x){ g(x); } }; }"],
  ["cpp", "function_definition", "void f(int x){ struct L { int x; void m(){ g(x); } }; }"],
  ["rust", "function_item", "fn f(x:i32){ let c=|(x,y)| g(x); }"],
] as const)("excludes shadowing locals in %s", async (language, type, code) => {
  const fn = (await parseCode(code, language))?.rootNode.descendantsOfType(type)[0];
  if (!fn || fn.hasError) throw Error("Invalid shadowing fixture");
  expect(detectForwardedParameters(fn, ["x"], language)).toEqual([]);
});

it("retains a Go parameter redeclared in a grouped short declaration", async () => {
  const fn = (
    await parseCode("package a\nfunc f(x int){x,y:=1,2; g(x,y)}", "go")
  )?.rootNode.descendantsOfType("function_declaration")[0];
  if (!fn || fn.hasError) throw Error("Invalid Go fixture");
  expect(detectForwardedParameters(fn, ["x"], "go")).toEqual(["x"]);
});

it("retains a parameter captured by a C++ lambda that takes other parameters", async () => {
  const fn = (
    await parseCode("void f(int x){ auto l=[&](int y){ g(x); }; }", "cpp")
  )?.rootNode.descendantsOfType("function_definition")[0];
  if (!fn || fn.hasError) throw Error("Invalid C++ fixture");
  expect(detectForwardedParameters(fn, ["x"], "cpp")).toEqual(["x"]);
});
