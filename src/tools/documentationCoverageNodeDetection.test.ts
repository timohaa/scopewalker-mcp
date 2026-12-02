import type Parser from "tree-sitter";
import { describe, expect, it } from "vitest";
import { firstNodeOfType, parseRoot } from "../testUtils/syntaxNodes.js";
import type { SupportedLanguage } from "../types/index.js";
import { hasDocumentation } from "./documentationCoverageAnalysis.js";
import { getDocumentableNode } from "./documentationCoverageNodeDetection.js";

/**
 * Characterization tests for documentable-node classification and doc lookup.
 *
 * The existing coverage for these is tool-level, which only sees aggregate
 * documented/undocumented counts. These pin each classification branch —
 * especially the parent-context rules for Ruby defs and C/C++ record members —
 * so splitting getDocumentableType cannot quietly reclassify a node type.
 */

/** Parses code and collects every documentable node, keyed by name. */
async function documentablesOf(
  code: string,
  language: SupportedLanguage
): Promise<Record<string, { type: string; lineCount: number }>> {
  const found: Record<string, { type: string; lineCount: number }> = {};

  /** Records every documentable node in the subtree by name. */
  function walk(node: Parser.SyntaxNode): void {
    const doc = getDocumentableNode(node);
    if (doc !== null) found[doc.name] = { type: doc.type, lineCount: doc.lineCount };
    for (const child of node.children) walk(child);
  }

  walk(await parseRoot(code, language));
  return found;
}

/** Parses code and returns whether the first node of the given type is documented. */
async function isDocumented(
  code: string,
  language: SupportedLanguage,
  nodeType: string
): Promise<boolean> {
  const target = await firstNodeOfType(code, language, nodeType);
  return hasDocumentation(target, code.split("\n"), language);
}

describe("getDocumentableNode - classification by node type", () => {
  it("classifies a TypeScript function and class", async () => {
    const found = await documentablesOf(`class Widget {}\nfunction build() {}`, "typescript");
    expect(found.Widget?.type).toBe("class");
    expect(found.build?.type).toBe("function");
  });

  it("classifies a TypeScript class method as method", async () => {
    const found = await documentablesOf(`class W { resize() {} }`, "typescript");
    expect(found.resize?.type).toBe("method");
  });

  it("classifies a named arrow function as function", async () => {
    const found = await documentablesOf(`const build = () => {};`, "typescript");
    expect(found.build?.type).toBe("function");
  });

  it("ignores an inline callback arrow", async () => {
    const found = await documentablesOf(`items.map(item => item.id);`, "typescript");
    expect(Object.keys(found)).toHaveLength(0);
  });

  it("reports lineCount spanning the whole declaration", async () => {
    const found = await documentablesOf(`function f() {\n  return 1;\n}`, "typescript");
    expect(found.f?.lineCount).toBe(3);
  });
});

describe("getDocumentableNode - parent-context rules", () => {
  it("classifies a Ruby module-level def as function and a class member as method", async () => {
    const found = await documentablesOf(
      `def free_fn\n  1\nend\n\nclass C\n  def member\n    2\n  end\nend`,
      "ruby"
    );
    expect(found.free_fn?.type).toBe("function");
    expect(found.member?.type).toBe("method");
  });

  it("classifies a C++ in-class member as method and a free function as function", async () => {
    const found = await documentablesOf(
      `class Point {\n  void reset() {}\n};\nint main() { return 0; }`,
      "cpp"
    );
    expect(found.reset?.type).toBe("method");
    expect(found.main?.type).toBe("function");
  });

  it("classifies a C header prototype as function", async () => {
    const found = await documentablesOf(`int compute(int a);`, "c");
    expect(found.compute?.type).toBe("function");
  });

  it("classifies a C++ struct as class", async () => {
    const found = await documentablesOf(`struct Pair { int a; };`, "cpp");
    expect(found.Pair?.type).toBe("class");
  });

  it("classifies a Go method declaration as method", async () => {
    const found = await documentablesOf(
      `package m\nfunc (p *Point) Move() {}\nfunc Free() {}`,
      "go"
    );
    expect(found.Move?.type).toBe("method");
    expect(found.Free?.type).toBe("function");
  });
});

const TS_FN = "function_declaration";
const PY_FN = "function_definition";

it.each([
  [
    "a JSDoc block directly above a function",
    `/** Builds it. */\nfunction build() {}`,
    "typescript",
    TS_FN,
    true,
  ],
  [
    "only a plain line comment above",
    `// just a note\nfunction build() {}`,
    "typescript",
    TS_FN,
    false,
  ],
  [
    "a doc comment separated by a blank line",
    `/** Builds it. */\n\nfunction build() {}`,
    "typescript",
    TS_FN,
    false,
  ],
  [
    "a decorator between the doc comment and the declaration",
    `class C {\n  /** Runs it. */\n  @log()\n  run() {}\n}`,
    "typescript",
    "method_definition",
    true,
  ],
  [
    "a multi-line JSDoc block",
    `/**\n * Builds it.\n * @returns nothing\n */\nfunction build() {}`,
    "typescript",
    TS_FN,
    true,
  ],
  ["nothing above the declaration", `function build() {}`, "typescript", TS_FN, false],
  [
    "a Python docstring inside the function body",
    `def build():\n    """Builds it."""\n    pass`,
    "python",
    PY_FN,
    true,
  ],
  [
    "a Python class docstring above its first method",
    `class Holder:\n    """Holds things."""\n    def bare_method(self): pass`,
    "python",
    PY_FN,
    false,
  ],
  [
    "a Python # comment above the def",
    `# Builds it.\ndef build():\n    pass`,
    "python",
    PY_FN,
    false,
  ],
  [
    "a Go doc comment above the function",
    `package m\n\n// Build builds it.\nfunc Build() {}`,
    "go",
    TS_FN,
    true,
  ],
  ["a Rust /// doc comment", `/// Builds it.\nfn build() {}`, "rust", "function_item", true],
] as const)(
  "hasDocumentation given %s returns %s",
  async (_case, code, language, nodeType, expected) => {
    expect(await isDocumented(code, language, nodeType)).toBe(expected);
  }
);

it.each([
  ['("one" r"two")', true],
  ['b"one" b"two"', false],
  ['"one" f"two"', false],
  ['"one" + "two"', false],
])("classifies Python docstring %s", async (expr, expected) => {
  expect(await isDocumented("def example():\n    " + expr, "python", "function_definition")).toBe(
    expected
  );
});
it("recognizes C++ function declarators through attributes and pointer returns", async () => {
  expect(
    Object.keys(
      await documentablesOf(
        "int f [[deprecated]] (int); int (*factory(double))(int); int (*callback)(int);",
        "cpp"
      )
    )
  ).toEqual(["f", "factory"]);
});
