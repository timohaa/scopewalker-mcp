import { describe, expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

/** Scans fixture files and returns the whole coverage result. */
async function scan(files: Record<string, string>): Promise<DocumentationCoverageResult> {
  const path = await scratchFiles(files);
  return parseContent(await handler({ path })) as DocumentationCoverageResult;
}

/** Path, name and line of each undocumented item, in scan order. */
function reported(result: DocumentationCoverageResult): [string, string, number][] {
  return result.undocumented_items.map((item) => [item.path, item.name, item.line]);
}

// A declaration and its definition in one file are one symbol, as they are
// when a header holds the declaration.
describe("documentationCoverage - C++ declaration and definition in one file", () => {
  it("reports an undocumented member once, at its in-class declaration", async () => {
    const result = await scan({
      "a.cpp": `/// A.
class A {
public:
  int size();
  operator bool() const;
};

int A::size() { return 0; }

A::operator bool() const { return true; }
`,
    });
    expect(reported(result)).toEqual([
      ["a.cpp", "size", 4],
      ["a.cpp", "operator bool", 5],
    ]);
    expect(result.summary.total_symbols).toBe(3);
  });

  it.each([
    ["the declaration", "  /// Size.\n  int size();", "int A::size() { return 0; }"],
    ["the definition", "  int size();", "/// Size.\nint A::size() { return 0; }"],
  ])("counts the member documented when %s has the comment", async (_label, member, definition) => {
    const result = await scan({
      "a.cpp": `/// A.\nclass A {\npublic:\n${member}\n};\n\n${definition}\n`,
    });
    expect(reported(result)).toEqual([]);
    expect(result.coverage).toMatchObject({ documented: 2, undocumented: 0 });
  });

  it("keeps overloads separate when each has a declaration and a definition", async () => {
    const result = await scan({
      "a.cpp": `/// A.
struct A {
  int at(int index);
  int at(int index) const;
  int at(double position);
};

int A::at(int index) { return index; }
int A::at(int index) const { return index; }
int A::at(double position) { return 0; }
`,
    });
    expect(reported(result)).toEqual([
      ["a.cpp", "at", 3],
      ["a.cpp", "at", 4],
      ["a.cpp", "at", 5],
    ]);
    expect(result.summary.total_symbols).toBe(4);
  });

  it("counts a free function's prototype and definition once", async () => {
    const result = await scan({
      "unit.cpp": "int total(int count);\n\nint total(int count) { return count; }\n",
      "unit.c": "int sum(int count);\n\nint sum(int count) { return count; }\n",
    });
    expect(reported(result)).toEqual([
      ["unit.c", "sum", 1],
      ["unit.cpp", "total", 1],
    ]);
  });

  it("reports at the header when the source file repeats the declaration", async () => {
    const result = await scan({
      "api.hpp": "int total(int count);\n",
      "api.cpp": "int total(int count);\n\nint total(int count) { return count; }\n",
    });
    expect(reported(result)).toEqual([["api.hpp", "total", 1]]);
  });
});

// Two declarations, or two definitions, that differ in their text around the
// parameter list are different functions, not one function declared twice.
describe("documentationCoverage - same-signature C++ functions in one file", () => {
  it("counts functions that differ only in return type or template parameters", async () => {
    const result = await scan({
      "sfinae.hpp": `template <typename T> std::enable_if_t<A<T>, int> pick(T value);
template <typename T> std::enable_if_t<!A<T>, int> pick(T value);

template <typename T, std::enable_if_t<A<T>, int> = 0> void put(T value) {}
template <typename T, std::enable_if_t<!A<T>, int> = 0> void put(T value) {}

template <typename T> auto tail(T value) -> std::enable_if_t<A<T>, int>;
template <typename T> auto tail(T value) -> std::enable_if_t<!A<T>, int>;
`,
    });
    expect(reported(result)).toEqual([
      ["sfinae.hpp", "pick", 1],
      ["sfinae.hpp", "pick", 2],
      ["sfinae.hpp", "put", 4],
      ["sfinae.hpp", "put", 5],
      ["sfinae.hpp", "tail", 7],
      ["sfinae.hpp", "tail", 8],
    ]);
  });

  it("pairs each of two such declarations with its definition", async () => {
    const result = await scan({
      "pairs.cpp": `template <typename T> std::enable_if_t<A<T>, int> pick(T value);
template <typename T> std::enable_if_t<!A<T>, int> pick(T value);

template <typename T> std::enable_if_t<A<T>, int> pick(T value) { return 1; }
template <typename T> std::enable_if_t<!A<T>, int> pick(T value) { return 2; }
`,
    });
    expect(reported(result)).toEqual([
      ["pairs.cpp", "pick", 1],
      ["pairs.cpp", "pick", 2],
    ]);
  });

  it("counts a member of a class template once with its out-of-line definition", async () => {
    const result = await scan({
      "box.hpp": `/// Box.
template <typename T> struct Box {
  int size();
};

template <typename T> int Box<T>::size() { return 0; }
`,
    });
    expect(reported(result)).toEqual([["box.hpp", "size", 3]]);
    expect(result.summary.total_symbols).toBe(2);
  });

  it("counts a prototype repeated in one file once, as it does across two files", async () => {
    const result = await scan({
      "one.cpp": "int total(int count);\nint total(int n);\n",
      "two.hpp": "int sum(int count);\n",
      "two.cpp": "int sum(int n);\n",
      "c.c": "int add(int count);\nint add(int n);\n",
    });
    expect(reported(result)).toEqual([
      ["c.c", "add", 1],
      ["one.cpp", "total", 1],
      ["two.hpp", "sum", 1],
    ]);
  });

  it("counts a definition repeated under a preprocessor branch once", async () => {
    const result = await scan({
      "branch.cpp": `#ifdef FAST
int total(int count) { return count; }
#else
int total(int count) { return count + 1; }
#endif
`,
    });
    expect(reported(result)).toEqual([["branch.cpp", "total", 2]]);
  });

  it("credits every same-signature function when one of them has a comment", async () => {
    const result = await scan({
      "mixed.cpp": `/// Picks.
template <typename T> std::enable_if_t<A<T>, int> pick(T value);

template <typename T> std::enable_if_t<A<T>, int> pick(T value) { return 1; }
template <typename T> std::enable_if_t<!A<T>, int> pick(T value) { return 2; }
`,
    });
    expect(reported(result)).toEqual([]);
    expect(result.coverage).toMatchObject({ documented: 2, undocumented: 0 });
  });
});

// A \`.h\` file is parsed as C, where functions have no overload signature.
describe("documentationCoverage - C++ overloads in a header parsed as C", () => {
  it("counts each overload declared or defined in the header", async () => {
    const result = await scan({
      "api.h": `void draw(int size);
void draw(double size);
void draw(int width, int height);

inline int area(int side) { return side * side; }
inline int area(int width, int height) { return width * height; }
`,
    });
    expect(reported(result).map(([, name, line]) => [name, line])).toEqual([
      ["draw", 1],
      ["draw", 2],
      ["draw", 3],
      ["area", 5],
      ["area", 6],
    ]);
  });

  it("counts a C prototype once with a definition that spells its parameters differently", async () => {
    const result = await scan({
      "legacy.c": "int run();\n\nint run(int count) { return count; }\n",
      "static.c": "static int helper();\n\nint helper(int count) { return count; }\n",
    });
    expect(reported(result)).toEqual([["legacy.c", "run", 1]]);
  });
});
