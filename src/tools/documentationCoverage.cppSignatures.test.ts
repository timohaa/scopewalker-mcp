import { describe, expect, it } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";
import { cSignature } from "./documentationCoverageCppSignature.js";

/** Reads the overload signature of a real parsed member declaration. */
async function signature(member: string): Promise<string> {
  const tree = await parseCode(`struct W { void render(${member}; };`, "cpp");
  const field = tree?.rootNode.descendantsOfType("field_declaration")[0];
  if (!field || tree.rootNode.hasError) throw new Error("Invalid member fixture");
  return cSignature(field);
}

/** Scans fixture files and returns the names reported as undocumented. */
async function undocumentedIn(files: Record<string, string>): Promise<string[]> {
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");
  const path = await scratchFiles(files);
  const result = parseContent(await handler({ path })) as DocumentationCoverageResult;
  return result.undocumented_items.map((item) => item.name);
}

describe("C++ visibility signature matching", () => {
  it("ignores parameter bindings, comments and default arguments", async () => {
    expect(await signature("const int * /* units */ value = nullptr) const &")).toBe(
      await signature("const int *) const &")
    );
  });

  it.each(["int &) const &", "double *) const &", "int *) &", "int *) const &&"])(
    "distinguishes the overload with %s",
    async (other) => {
      expect(await signature(other)).not.toBe(await signature("int *) const &"));
    }
  );
});

it("matches a factory by its own parameters", async () => {
  const tree = await parseCode("int (*factory(double))(int);", "cpp");
  const declaration = tree?.rootNode.firstNamedChild;
  if (!declaration || tree.rootNode.hasError) throw new Error("Invalid factory declaration");
  expect(cSignature(declaration)).toBe(await signature("double)"));
});

describe("C++ signatures that declare the same overload", () => {
  it.each([
    ["an unnamed and a named sized array", "int [N])", "int values[N])"],
    ["(void) and an empty list", "void)", ")"],
    ["a const and a plain by-value parameter", "const int count)", "int count)"],
    ["an unnamed const by-value parameter", "const int)", "int)"],
    ["const before and after a referenced type", "const int &value)", "int const &value)"],
    ["const before and after a pointed-to type", "const char *)", "char const *text)"],
    ["a const and a plain pointer parameter", "int *const p)", "int *p)"],
    ["an unnamed const pointer parameter", "int *const)", "int *)"],
    ["a volatile pointer parameter", "int *const volatile p)", "int *p)"],
    ["a const pointer to a pointer", "int **const p)", "int **p)"],
    ["a const pointer to a function", "int (*const callback)(int))", "int (*callback)(int))"],
    [
      "a const pointer in a callback's own parameters",
      "void (*cb)(int *const))",
      "void (*cb)(int *))",
    ],
  ])("matches %s", async (_label, first, second) => {
    expect(await signature(first)).toBe(await signature(second));
  });

  it.each([
    ["the array size", "int [N])", "int [M])"],
    ["const on a referenced type", "const int &)", "int &)"],
    ["const on a pointed-to type", "const char *)", "char *)"],
    ["a void pointer parameter", "void *)", ")"],
    ["const on the type a const pointer points to", "const int *const p)", "int *const p)"],
    ["const on an inner pointer level", "int *const *p)", "int **p)"],
    ["const on a referenced pointer", "int *const &p)", "int *&p)"],
    ["const on the pointers in an array", "int *const p[3])", "int *p[3])"],
    ["const on a pointer template argument", "Box<int *const> box)", "Box<int *> box)"],
    ["const on a callback's returned pointer", "int *const (*cb)(int))", "int *(*cb)(int))"],
  ])("distinguishes overloads by %s", async (_label, first, second) => {
    expect(await signature(first)).not.toBe(await signature(second));
  });

  it("keeps a static function's definition file-local across spellings", async () => {
    const names = await undocumentedIn({
      "unit.cpp": `static int reset(void);
int reset() { return 0; }

static int scale(const int factor);
int scale(int factor) { return factor; }

static int read(const int &value);
int read(int const &value) { return value; }

static int sum(int [N]);
int sum(int values[N]) { return values[0]; }

static int first(int *values);
int first(int *const values) { return values[0]; }
`,
    });
    expect(names).toEqual([]);
  });

  it("credits a public overload's definition written with trailing const", async () => {
    const names = await undocumentedIn({
      "w.hpp": `/// Widget.
struct W {
  void render(const int &value);
private:
  void render(double);
};
`,
      "w.cpp": `/// Renders the value.
void W::render(int const &value) {}
`,
    });
    expect(names).toEqual([]);
  });

  it("credits a public overload's definition written with a const pointer parameter", async () => {
    const names = await undocumentedIn({
      "w.hpp": `/// Widget.
struct W {
  void render(int *value);
private:
  void render(double);
};
`,
      "w.cpp": `/// Renders the value.
void W::render(int *const value) {}
`,
    });
    expect(names).toEqual([]);
  });
});
