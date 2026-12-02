import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { detectGrammar, countImports, getComments, getFunctions, parseCode } from "./treeSitter.js";

describe("getFunctions", () => {
  it.each([
    [
      "TypeScript declarations",
      "typescript",
      `function foo() {}\nexport function baz(x: number): number { return x; }`,
      [
        ["foo", 1],
        ["baz", 2],
      ],
    ],
    ["a TypeScript arrow function", "typescript", `const bar = () => {};`, [["bar", 1]]],
    [
      "TypeScript functions on consecutive lines",
      "typescript",
      `function first() {}\nfunction second() {}`,
      [
        ["first", 1],
        ["second", 2],
      ],
    ],
    [
      "TypeScript class methods",
      "typescript",
      `class MyClass {\n  method1() {}\n  async method2() {}\n}`,
      [
        ["method1", 2],
        ["method2", 3],
      ],
    ],
    [
      "Python functions",
      "python",
      `def foo():\n    pass\n\ndef bar():\n    pass`,
      [
        ["foo", 1],
        ["bar", 4],
      ],
    ],
    [
      "Go functions",
      "go",
      `package main\n\nfunc main() {}\n\nfunc helper(x int) int {\n    return x\n}`,
      [
        ["main", 3],
        ["helper", 5],
      ],
    ],
    [
      "Ruby methods, including a singleton method",
      "ruby",
      `def regular_method\n  puts "hello"\nend\n\ndef self.class_method\n  puts "class method"\nend\n\nclass MyClass\n  def instance_method\n    "instance"\n  end\nend`,
      [
        ["regular_method", 1],
        ["class_method", 5],
        ["instance_method", 10],
      ],
    ],
    [
      "Rust functions",
      "rust",
      `fn main() {\n    println!("Hello");\n}\n\nfn helper(x: i32) -> i32 {\n    x + 1\n}`,
      [
        ["main", 1],
        ["helper", 5],
      ],
    ],
    [
      "Java methods and constructors",
      "java",
      `public class MyClass {\n    public void doSomething() {\n        System.out.println("hello");\n    }\n\n    public MyClass() {\n        // constructor\n    }\n}`,
      [
        ["doSomething", 2],
        ["MyClass", 6],
      ],
    ],
  ] as const)("extracts %s with their start lines", async (_case, language, code, expected) => {
    const functions = await getFunctions(code, language);
    expect(functions.map((f) => [f.name, f.startLine])).toEqual(expected);
  });

  it("names an unparenthesized single-param arrow after its binding", async () => {
    const code = `const dbl = x => x * 2;
const dbl2 = (x) => x * 2;`;
    const functions = await getFunctions(code, "typescript");
    // The bare parameter identifier must not be mistaken for a function name;
    // the name comes from the variable the arrow is bound to.
    expect(functions.map((f) => f.name)).toEqual(["dbl", "dbl2"]);
  });

  it("finds a function despite realistic deep nesting (below the walk depth cap)", async () => {
    const nestCount = 40;
    const opens = "if (true) {\n".repeat(nestCount);
    const closes = "}\n".repeat(nestCount);
    const code = `function deeplyNested() {\n${opens}${closes}}`;
    const functions = await getFunctions(code, "typescript");
    expect(functions.map((f) => f.name)).toEqual(["deeplyNested"]);
  });
});

describe("parseCode", () => {
  it("keeps TypeScript assertions and TSX elements distinct across cached parses", async () => {
    const cast = "const x = <number>foo;\nfunction later() {}";
    for (const [file, code, node] of [
      ["cast.ts", cast, "type_assertion"],
      ["component.TSX", "const view = <Button />;", "jsx_self_closing_element"],
      ["cast.ts", cast, "type_assertion"],
    ] as const) {
      const grammar = detectGrammar(file);
      if (grammar === null) throw new Error("Missing grammar for " + file);
      const root = (await parseCode(code, grammar))?.rootNode;
      expect(root?.hasError).toBe(false);
      expect(root?.descendantsOfType(node)).toHaveLength(1);
      if (file === "cast.ts") expect(root?.lastNamedChild?.type).toBe("function_declaration");
    }
  });

  it.each([
    ["valid code", "const x = 1;", false],
    ["a syntax error, marking the tree instead of throwing", "function { broken", true],
  ])("returns a program tree for %s", async (_case, code, hasError) => {
    const root = (await parseCode(code, "typescript"))?.rootNode;
    expect(root?.type).toBe("program");
    expect(root?.hasError).toBe(hasError);
  });
});

describe("grammar-load failure guards", () => {
  let originalConsoleError: typeof console.error;

  beforeEach(() => {
    originalConsoleError = console.error;
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalConsoleError;
  });

  // An unsupported language has no loader, so loadGrammar returns null and every
  // caller must fall back to its empty value rather than throwing.
  it("returns no functions when the grammar cannot be loaded", async () => {
    // @ts-expect-error - unsupported language exercises the grammar-load failure path
    expect(await getFunctions("function f() {}", "nosuchlang")).toEqual([]);
  });

  it("returns a null tree when the grammar cannot be loaded", async () => {
    // @ts-expect-error - unsupported language exercises the grammar-load failure path
    expect(await parseCode("function f() {}", "nosuchlang")).toBeNull();
  });

  it("returns no comments when the grammar cannot be loaded", async () => {
    // @ts-expect-error - unsupported language exercises the grammar-load failure path
    expect(await getComments("// hi", "nosuchlang")).toEqual([]);
  });

  it("counts zero imports when the grammar cannot be loaded", async () => {
    // @ts-expect-error - unsupported language exercises the grammar-load failure path
    expect(await countImports('import "x"', "nosuchlang")).toBe(0);
  });
});
