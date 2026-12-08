import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");
/** Scans source files together so declaration and definition merging runs. */
async function scan(files: Record<string, string>): Promise<DocumentationCoverageResult> {
  return parseContent(
    await handler({ path: await scratchFiles(files) })
  ) as DocumentationCoverageResult;
}
it("credits ambient classes and JSDoc above matching overloads", async () => {
  const result = await scan({
    "types.ts": `/** Ambient. */
declare class Ambient {}
/** Abstract. */
export declare abstract class Abstract {}
/** Convert. */
export function convert(x:string): string;
export function convert(x:number): number;
export function convert(x:unknown) { return x; }
class Service {
 /** Load. */
 load(x:string): void;
 load(x:string|number) {}
 other() {}
}`,
  });
  expect(result.coverage.documented).toBe(4);
  expect(result.undocumented_items.map((i) => i.name)).toEqual(["Service", "other"]);
});
it("counts named generators, generator fields, private fields and static-block functions once", async () => {
  const result = await scan({
    "api.js":
      "const f = function* gen() {}; class C { genField = function* () {}; #priv = () => {}; static { function local() {} } }",
  });
  expect(result.undocumented_items.map((i) => [i.type, i.name])).toEqual([
    ["function", "gen"],
    ["class", "C"],
    ["method", "genField"],
    ["method", "#priv"],
    ["function", "local"],
  ]);
});
it.each([
  ["if", "if flag"],
  ["unless", "unless flag"],
  ["while", "while flag"],
  ["until", "until flag"],
  ["for", "for i in items"],
  ["case/when", "case flag\nwhen 1"],
  ["case/in", "case flag\nin Integer"],
  ["begin/rescue", "begin\nwork\nrescue Error"],
])("credits the first definition in a Ruby %s body", async (_label, prefix) => {
  const result = await scan({
    "api.rb": prefix + "\n  # Handles work.\n  def work_item; end\nend",
  });
  expect(result.coverage.documented).toBe(1);
  expect(result.undocumented_items).toEqual([]);
});
it("merges conditional records and pure virtual destructors while preserving member access", async () => {
  const result = await scan({
    "api.hpp": `#ifdef A
struct Handle {};
#else
struct Handle {};
#endif
class Base {
#if X
public:
 void open();
 virtual ~Base() = 0;
#else
private:
 void hidden();
#endif
};
inline Base::~Base() {}`,
    "empty.cpp": "// Empty",
  });
  expect(result.undocumented_items.map((i) => i.name)).toEqual(["Handle", "Base", "open", "~Base"]);
  expect(result.summary.files_analyzed).toBe(2);
});
it("matches typedef and template owners while preserving conversion target types", async () => {
  const result = await scan({
    "api.hpp": `typedef struct { void reset(); } Point;
template<class T> struct operator_cache {
 void flush();
 operator std::vector<int>();
 /// Converts doubles.
 operator std::vector<double>();
};
/// Resets.
void Point::reset() {}
/// Flushes.
template<class T> void operator_cache<T>::flush() {}`,
  });
  expect(result.undocumented_items.map((i) => i.name)).toEqual([
    "Point",
    "operator_cache",
    "operator std::vector<int>",
  ]);
});
