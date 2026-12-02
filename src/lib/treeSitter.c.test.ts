import { describe, it, expect } from "vitest";
import { getFunctions, parseCode } from "./treeSitter.js";

describe("C language support", () => {
  it("extracts C functions with their start lines", async () => {
    const code = `
int main(void) {
    return 0;
}

void helper(int x) {
    printf("%d", x);
}
`;
    const functions = await getFunctions(code, "c");
    expect(functions.map((f) => [f.name, f.startLine])).toEqual([
      ["main", 2],
      ["helper", 6],
    ]);
  });

  it("parses C code into a translation unit", async () => {
    const tree = await parseCode(`int foo(void) { return 42; }`, "c");
    expect(tree?.rootNode.type).toBe("translation_unit");
    expect(tree?.rootNode.hasError).toBe(false);
  });

  it("starts each C function at its declaration line, not a leading comment", async () => {
    const code = `// comment
int first(void) {
    return 1;
}

int second(void) {
    return 2;
}`;
    const functions = await getFunctions(code, "c");
    expect(functions.map((f) => [f.name, f.startLine])).toEqual([
      ["first", 2],
      ["second", 6],
    ]);
  });
});

describe("C++ language support", () => {
  it("parses C++ constructs with the real C++ grammar", async () => {
    const tree = await parseCode("class Foo { public: void bar() {} };", "cpp");
    expect(tree?.rootNode.type).toBe("translation_unit");
    // The C grammar cannot parse class definitions; the C++ grammar can
    expect(tree?.rootNode.children.map((c) => c.type)).toContain("class_specifier");
  });

  it("extracts class methods, namespaced functions, and free functions", async () => {
    const code = `#include <string>

namespace util {
int helper(int x) {
  return x + 1;
}
}

class Widget {
public:
  void render(int depth) {
    depth++;
  }
};

void Widget::resize(int w, int h) {
  w += h;
}

int main() {
  return 0;
}
`;
    const functions = await getFunctions(code, "cpp");
    expect(functions.map((f) => f.name)).toEqual(["helper", "render", "Widget::resize", "main"]);
  });
});
