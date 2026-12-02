import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { detectGrammar, countImports, getComments, getFunctions, parseCode } from "./treeSitter.js";

describe("getFunctions", () => {
  it("extracts TypeScript functions", async () => {
    const code = `function foo() {}
export function baz(x: number): number { return x; }`;
    const functions = await getFunctions(code, "typescript");
    expect(functions.length).toBeGreaterThanOrEqual(2);
    expect(functions.map((f) => f.name)).toContain("foo");
    expect(functions.map((f) => f.name)).toContain("baz");
  });

  it("extracts TypeScript arrow functions", async () => {
    const code = `const bar = () => {};`;
    const functions = await getFunctions(code, "typescript");
    expect(functions.length).toBeGreaterThanOrEqual(1);
  });

  it("names an unparenthesized single-param arrow after its binding", async () => {
    const code = `const dbl = x => x * 2;
const dbl2 = (x) => x * 2;`;
    const functions = await getFunctions(code, "typescript");
    // The bare parameter identifier must not be mistaken for a function name;
    // the name comes from the variable the arrow is bound to.
    expect(functions.map((f) => f.name)).toEqual(["dbl", "dbl2"]);
  });

  it("extracts TypeScript class methods", async () => {
    const code = `class MyClass {
  method1() {}
  async method2() {}
}`;
    const functions = await getFunctions(code, "typescript");
    expect(functions.length).toBe(2);
    expect(functions.map((f) => f.name)).toContain("method1");
    expect(functions.map((f) => f.name)).toContain("method2");
  });

  it("extracts Python functions", async () => {
    const code = `def foo():
    pass

def bar():
    pass`;
    const functions = await getFunctions(code, "python");
    const names = functions.map((f) => f.name);
    expect(names).toContain("foo");
    expect(names).toContain("bar");
  });

  it("extracts Go functions", async () => {
    const code = `package main

func main() {}

func helper(x int) int {
    return x
}`;
    const functions = await getFunctions(code, "go");
    const names = functions.map((f) => f.name);
    expect(names).toContain("main");
    expect(names).toContain("helper");
  });

  it("includes line numbers", async () => {
    const code = `function first() {}
function second() {}`;
    const functions = await getFunctions(code, "typescript");
    const named = functions.filter((f) => f.name !== "<anonymous>");
    expect(named.length).toBeGreaterThanOrEqual(2);
    expect(named[0]?.startLine).toBe(1);
  });

  it("finds a function despite realistic deep nesting (below the walk depth cap)", async () => {
    const nestCount = 40;
    const opens = "if (true) {\n".repeat(nestCount);
    const closes = "}\n".repeat(nestCount);
    const code = `function deeplyNested() {\n${opens}${closes}}`;
    const functions = await getFunctions(code, "typescript");
    expect(functions.map((f) => f.name)).toContain("deeplyNested");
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

  it("returns AST tree for valid code", async () => {
    const tree = await parseCode("const x = 1;", "typescript");
    expect(tree).not.toBeNull();
    expect(tree?.rootNode).toBeDefined();
  });

  it("handles syntax errors gracefully", async () => {
    const tree = await parseCode("function { broken", "typescript");
    expect(tree).not.toBeNull();
  });
});

describe("getFunctions - Ruby", () => {
  it("extracts Ruby methods", async () => {
    const code = `def regular_method
  puts "hello"
end

def self.class_method
  puts "class method"
end

class MyClass
  def instance_method
    "instance"
  end
end`;
    const functions = await getFunctions(code, "ruby");
    const names = functions.map((f) => f.name);
    const hasClassMethod = functions.some((f) => f.name.includes("class_method"));
    expect(names).toContain("regular_method");
    // singleton_method for self.class_method
    expect(hasClassMethod).toBe(true);
  });
});

describe("getFunctions - Rust", () => {
  it("extracts Rust functions", async () => {
    const code = `fn main() {
    println!("Hello");
}

fn helper(x: i32) -> i32 {
    x + 1
}`;
    const functions = await getFunctions(code, "rust");
    const names = functions.map((f) => f.name);
    expect(names).toContain("main");
    expect(names).toContain("helper");
  });
});

describe("getFunctions - Java", () => {
  it("extracts Java methods", async () => {
    const code = `public class MyClass {
    public void doSomething() {
        System.out.println("hello");
    }

    public MyClass() {
        // constructor
    }
}`;
    const functions = await getFunctions(code, "java");
    const names = functions.map((f) => f.name);
    expect(names).toContain("doSomething");
    expect(names).toContain("MyClass");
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
