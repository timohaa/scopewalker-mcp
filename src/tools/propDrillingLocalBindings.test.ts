import { expect, it } from "vitest";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import type { SupportedLanguage } from "../types/index.js";
import { detectForwardedParameters } from "./propDrillingForwarding.js";

const FUNCTION_TYPES: Partial<Record<SupportedLanguage, string>> = {
  rust: "function_item",
  go: "function_declaration",
  python: "function_definition",
  java: "method_declaration",
  c: "function_definition",
  cpp: "function_definition",
};

/** Reports whether the outermost function forwards its parameter `x`. */
async function forwardsX(language: SupportedLanguage, code: string): Promise<boolean> {
  const type = FUNCTION_TYPES[language];
  if (type === undefined) throw new Error(`No function type for ${language}`);
  const fn = await firstNodeOfType(code, language, type);
  if (fn.hasError) throw new Error(`Invalid ${language} fixture: ${code}`);
  return detectForwardedParameters(fn, ["x"], language).includes("x");
}

const go = (body: string): string => `package a\nfunc f(x int) { ${body} }`;
const java = (body: string): string => `class A { void f(int x) { ${body} } }`;
const anon = (body: string): string => java(`new B() { void m(Object o) { ${body} } };`);
const pyInner = (body: string): string =>
  `def f(x):\n    def inner():\n${body.replace(/^/gm, "        ")}\n`;
const pyCase = (pattern: string): string =>
  `def f(x):\n    match v:\n        case ${pattern}:\n            g(x)\n`;
const py = (body: string): string => `def f(x):\n${body.replace(/^/gm, "    ")}\n`;

// Every call below passes a local that reuses the parameter's name.
const SHADOWED: [string, SupportedLanguage, string][] = [
  ["Python recursive def", "python", py("def x():\n    g(x)")],
  ["Python class method using class binding", "python", py("class x:\n    def m(self): g(x)")],
  ["Python inner splat", "python", py("def inner(*x): g(x)")],
  ["Python inner keyword splat", "python", py("def inner(**x): g(x)")],
  ["Rust nested function", "rust", "fn f(x:i32) {fn local(){use crate::values::x; g(x);}}"],
  [
    "Rust nested impl",
    "rust",
    "fn f(x:i32) {impl A {const Y:i32 = {use crate::values::x; g(x)};}}",
  ],
  ...["const x:i32=1;", "static x:i32=1;", "fn x(){}"].map(
    (item): [string, SupportedLanguage, string] => [
      "block item " + item,
      "rust",
      "fn f(x:i32) {{g(x); " + item + "}}",
    ]
  ),
  ["Rust tuple let", "rust", "fn f(x: i32) { let (x, y) = p; g(x); }"],
  ["Rust struct let", "rust", "fn f(x: i32) { let S { x, y: z } = p; g(x); }"],
  ["Rust renamed struct field", "rust", "fn f(x: i32) { let S { y: x } = p; g(x); }"],
  ["Rust let-else", "rust", "fn f(x: i32) { let Some(x) = y else { return; }; g(x); }"],
  ["Rust for", "rust", "fn f(x: i32) { for (i, x) in xs { g(x); } }"],
  ["Rust if let", "rust", "fn f(x: i32) { if let Some(x) = y { g(x); } }"],
  ["Rust while let", "rust", "fn f(x: i32) { while let Some(x) = it.next() { g(x); } }"],
  ["Rust match arm", "rust", "fn f(x: i32) { match y { Some(x) if h(x) => g(x), _ => g(0) } }"],
  ["Go range", "go", go("for _, x := range xs { g(x) }")],
  ["Go block variable", "go", go("{ var x int; g(x) }")],
  ["Go block constant", "go", go("{ const x = 1; g(x) }")],
  ["Go select receive", "go", go("select { case x := <-ch: g(x) }")],
  ["Go type switch", "go", go("switch x := y.(type) { case int: g(x) }")],
  ["Go switch initializer", "go", go("switch x := h(); x { case 1: g(x) }")],
  ["Python list comprehension", "python", "def f(x):\n    return [g(x) for x in xs]\n"],
  ["Python dict comprehension", "python", "def f(x):\n    return {k: g(x) for k, x in xs}\n"],
  ["Python generator expression", "python", "def f(x):\n    return any(g(x) for x in xs)\n"],
  ["Python for in the same function", "python", "def f(x):\n    for x in xs:\n        g(x)\n"],
  ["Python with in the same function", "python", "def f(x):\n    with o() as x:\n        g(x)\n"],
  [
    "Python except in the same function",
    "python",
    "def f(x):\n    try:\n        h()\n    except E as x:\n        g(x)\n",
  ],
  ["Python for that ended before the call", "python", py("for x in xs:\n    pass\ng(x)")],
  ["Python async for that ended", "python", `async ${py("async for x in xs:\n    pass\ng(x)")}`],
  [
    "Python conditional for that ended",
    "python",
    py("if c:\n    for x in xs:\n        pass\ng(x)"),
  ],
  ["Python with that ended before the call", "python", py("with o() as x:\n    pass\ng(x)")],
  ["Python earlier item of the same with", "python", py("with o() as x, h(x) as y:\n    pass")],
  [
    "Python match that ended before the call",
    "python",
    py("match v:\n    case [x]:\n        pass\ng(x)"),
  ],
  ["Python import in the same function", "python", py("import x\ng(x)")],
  ["Python dotted import in the same function", "python", py("import x.y\ng(x)")],
  ["Python aliased import in the same function", "python", py("import a.b as x\ng(x)")],
  ["Python from-import in the same function", "python", py("from m import y as x\ng(x)")],
  ["Python def in the same function", "python", py("def x():\n    pass\ng(x)")],
  ["Python class in the same function", "python", py("class x:\n    pass\ng(x)")],
  ["Python nested for", "python", pyInner("for x in xs:\n    g(x)")],
  ["Python nested with", "python", pyInner("with o() as x:\n    g(x)")],
  ["Python nested except", "python", pyInner("try:\n    h()\nexcept E as x:\n    g(x)")],
  ["Python nested tuple assignment", "python", pyInner("a, x = 1, 2\ng(x)")],
  ["Python nested global", "python", pyInner("global x\ng(x)")],
  ["Python match capture", "python", pyCase("x")],
  ["Python match capture read by the guard", "python", pyCase("[x, y] if g(x)")],
  ["Python match sequence capture", "python", pyCase("[x, y]")],
  ["Python match positional class capture", "python", pyCase("Point(x, 0)")],
  ["Python match keyword class capture", "python", pyCase("Point(x=x)")],
  ["Python match mapping capture", "python", pyCase('{"k": x}')],
  ["Python match as capture", "python", pyCase("_ as x")],
  ["Python match star capture", "python", pyCase("[*x]")],
  ["Python match double-star capture", "python", pyCase('{"k": 1, **x}')],
  ["Python match alternative capture", "python", pyCase("[x] | x")],
  ["Python nested match capture", "python", pyInner("match v:\n    case [x]:\n        pass\ng(x)")],
  ["Python class attribute", "python", "def f(x):\n    class K:\n        x = 2\n        g(x)\n"],
  ["Java local in an anonymous class", "java", java("new B() { void m() { int x = 2; g(x); } };")],
  [
    "Java catch in an anonymous class",
    "java",
    java("new B() { void m() { try { h(); } catch (E x) { g(x); } } };"),
  ],
  [
    "Java for-each in an anonymous class",
    "java",
    java("new B() { void m() { for (int x : xs) g(x); } };"),
  ],
  ["Java field of an anonymous class", "java", java("new B() { int x; void m() { g(x); } };")],
  ["Java resource in an anonymous class", "java", anon("try (R x = open()) { g(x); }")],
  ["Java instanceof pattern in an anonymous class", "java", anon("if (o instanceof Foo x) g(x);")],
  [
    "Java negated instanceof pattern in an anonymous class",
    "java",
    anon("if (!(o instanceof Foo x)) return; g(x);"),
  ],
  [
    "Java record pattern in an anonymous class",
    "java",
    anon("if (o instanceof P(int x, Q(var y))) g(x);"),
  ],
  [
    "Java nested record pattern in an anonymous class",
    "java",
    anon("if (o instanceof P(Q(var x), int y)) g(x);"),
  ],
  [
    "Java switch rule pattern in an anonymous class",
    "java",
    anon("switch (o) { case Foo x when h(x) -> g(x); default -> g(1); }"),
  ],
  [
    "Java switch group pattern in an anonymous class",
    "java",
    anon("switch (o) { case Foo x: g(x); break; default: }"),
  ],
  [
    "Java switch record pattern in an anonymous class",
    "java",
    anon("switch (o) { case P(int x, int y) -> g(x); default -> g(1); }"),
  ],
  [
    "Java instanceof pattern in a local class",
    "java",
    java("class L { void m(Object o) { if (o instanceof Foo x) g(x); } }"),
  ],
  ["C++ range for", "cpp", "void f(int x) { for (auto x : xs) { g(x); } }"],
  [
    "C++ range for with structured binding",
    "cpp",
    "void f(int x) { for (auto& [x, y] : xs) g(x); }",
  ],
  ["C++ structured binding", "cpp", "void f(int x) { { auto [x, y] = p; g(x); } }"],
  ["C++ while condition", "cpp", "void f(int x) { while (int x = h()) { g(x); } }"],
];

it.each(SHADOWED)("hides the parameter behind a %s", async (_case, language, code) => {
  expect(await forwardsX(language, code)).toBe(false);
});

// Every call below passes the parameter itself, next to a same-named local
// whose scope has ended or never covered the call.
const FORWARDED: [string, SupportedLanguage, string][] = [
  ["C++ range initializer", "cpp", "void f(int x){ for(int x=0; auto y: items) {} g(x); }"],
  ["Go switch alias initializer", "go", go("switch x := g(x).(type) { case int: h(x) }")],
  ["Python outer comprehension iterable", "python", py("return [y for x in g(x)]")],
  ["Python nested default", "python", py("def x(x=g(x)): pass")],
  ["Java sibling switch rule", "java", anon("switch (o) { case Foo x -> h(); default -> g(x); }")],
  [
    "Java sibling switch group",
    "java",
    anon("switch (o) { case Foo x: h(); break; default: g(x); }"),
  ],
  ["Java instanceof else", "java", anon("if(o instanceof Foo x) h(); else g(x);")],
  ["Java instanceof after if", "java", anon("if(o instanceof Foo x) h(); g(x);")],
  ["Java catch after resource", "java", anon("try(R x=open()) {} catch(E e){ g(x); }")],
  ["Java finally after resource", "java", anon("try(R x=open()) {} finally { g(x); }")],
  ["C++ while condition", "cpp", "void f(int x) { while (int x = h()) { g(1); } g(x); }"],
  ["C++ switch condition", "cpp", "void f(int x) { switch (int x = h()) { case 1: g(1); } g(x); }"],
  ["C++ range for", "cpp", "void f(int x) { for (auto y : h(x)) { } }"],
  ["Go switch initializer", "go", go("{ switch x := h(); x { case 1: g(1) }; g(x) }")],
  ["Go case clause", "go", go("{ switch y { case 1: x := 2; g(1) }; g(x) }")],
  ["Go range assignment", "go", go("if ok { for x = range xs { g(x) } }")],
  ["Go type switch without an alias", "go", go("switch y.(type) { case int: g(x) }")],
  ["Python nested class attribute", "python", pyInner("class K:\n    x = 2\ng(x)")],
  [
    "Python class attribute read from a method",
    "python",
    "def f(x):\n    class K:\n        x = 2\n        def m(self):\n            g(x)\n",
  ],
  ["Python nonlocal assignment", "python", pyInner("nonlocal x\nx = 2\ng(x)")],
  ["Python reassignment in the same function", "python", "def f(x):\n    x = x or 1\n    g(x)\n"],
  ["Python for", "python", "def f(x):\n    for x in h(x):\n        pass\n"],
  ["Python with", "python", py("with h(x) as x:\n    pass")],
  ["Python call before a for", "python", py("g(x)\nfor x in xs:\n    pass")],
  ["Python call before a with", "python", py("g(x)\nwith o() as x:\n    pass")],
  ["Python call before a match", "python", py("g(x)\nmatch v:\n    case [x]:\n        pass")],
  ["Python call before an import", "python", py("g(x)\nimport x")],
  // An except target is unbound when its handler ends, so only the parameter reaches the call.
  ["Python except that ended", "python", py("try:\n    h()\nexcept E as x:\n    pass\ng(x)")],
  [
    "Python match in a nested function",
    "python",
    py("def inner():\n    match v:\n        case [x]:\n            pass\ng(x)"),
  ],
  [
    "Python for in a nested function",
    "python",
    py("def inner():\n    for x in xs:\n        pass\ng(x)"),
  ],
  ["Python match dotted value pattern", "python", pyCase("K.x | K(y=a.x)")],
  ["Python match class name", "python", pyCase("x()")],
  [
    "Python match capture in another arm",
    "python",
    "def f(x):\n    match v:\n        case [x]:\n            pass\n        case _:\n            g(x)\n",
  ],
  ["Rust if let", "rust", "fn f(x: i32) { if let Some(x) = y { g(1); } else { g(x); } }"],
  ["Rust match arm", "rust", "fn f(x: i32) { match y { Some(x) => g(1), _ => g(x) } }"],
  ["Rust inner let", "rust", "fn f(x: i32) { { let (x, y) = p; } g(x); }"],
  ["Java local", "java", java("int y = 2; g(x);")],
  [
    "Java instanceof pattern in another method",
    "java",
    java("new B() { void m(Object o) { if (o instanceof Foo x) h(1); } void n() { g(x); } };"),
  ],
  [
    "Java instanceof pattern later in the method",
    "java",
    anon("g(x); if (o instanceof Foo x) h(1);"),
  ],
  ["Java record pattern type name", "java", anon("if (o instanceof x(int y)) g(1); g(x);")],
];

it.each(FORWARDED)("keeps the parameter visible after a %s", async (_case, language, code) => {
  expect(await forwardsX(language, code)).toBe(true);
});

it("keeps the outer parameter visible after a C++ lambda capture with no body", async () => {
  const fn = await firstNodeOfType("void f(int x) { [x=0]; g(x); }", "cpp", "function_definition");
  expect(fn.hasError).toBe(true);
  expect(detectForwardedParameters(fn, ["x"], "cpp")).toEqual(["x"]);
});
