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
