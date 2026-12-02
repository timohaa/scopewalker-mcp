import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type {
  CodeInventoryResult,
  ComplexityMetricsResult,
  DeadCodeResult,
  DocumentationCoverageResult,
  FunctionCountsResult,
} from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";
import { registerComplexityMetricsTool } from "./complexityMetrics.js";
import { registerDeadCodeTool } from "./deadCode.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";
import { registerFunctionsTool } from "./functions.js";

/**
 * A C++ conversion operator (`operator bool() const`) is a member function that
 * every tool names by its target type, counts once, and never reports as dead:
 * a conversion runs without its name being written.
 */

const WIDGET_CPP = `/** A widget. */
class Widget {
public:
  operator bool() const;
  explicit operator int() const { return 1; }
  /** Converts to long. */
  operator long() const { return 1; }
private:
  operator char() const { return 'a'; }
  operator short() const;
  void unusedHelper() {}
};
Widget::operator bool() const { return true; }
Widget::operator short() const { return 1; }
`;

// The class body lives in the header, so these definitions have no record beside them.
const GADGET_HPP = `/** A gadget. */
class Gadget {
public:
  operator bool() const;
private:
  operator int() const;
};
`;
const GADGET_CPP = `Gadget::operator bool() const { return true; }
N::Gadget::operator T&() noexcept { return t; }
`;

/** Writes the fixtures into a scratch directory. */
function writeFixtures(): Promise<string> {
  return scratchFiles({
    "widget.cpp": WIDGET_CPP,
    "gadget.hpp": GADGET_HPP,
    "gadget.cpp": GADGET_CPP,
  });
}

it("get_code_inventory lists each conversion operator once, as a member of its class", async () => {
  const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");
  const result = parseContent(
    await handler({ path: await writeFixtures(), include_private: true })
  ) as CodeInventoryResult;
  const items = Object.fromEntries(
    result.inventory.map((file) => [
      file.file,
      file.items.map((item) => [
        item.name,
        item.type,
        (item.methods ?? []).map((method) => [method.name, method.visibility]),
      ]),
    ])
  );
  expect(items).toEqual({
    "widget.cpp": [
      [
        "Widget",
        "class",
        [
          ["operator bool", "public"],
          ["operator int", "public"],
          ["operator long", "public"],
          ["operator char", "private"],
          ["operator short", "private"],
          ["unusedHelper", "private"],
        ],
      ],
    ],
    "gadget.hpp": [
      [
        "Gadget",
        "class",
        [
          ["operator bool", "public"],
          ["operator int", "private"],
        ],
      ],
    ],
    "gadget.cpp": [
      ["Gadget::operator bool", "function", []],
      ["N::Gadget::operator T&", "function", []],
    ],
  });
});

it.each([
  [
    "a private one defined in its class",
    "unit.cpp",
    "class Flag {\nprivate:\n  operator char() const { return 'a'; }\n  void unusedHelper() {}\n};\n",
  ],
  [
    "a private one declared in a source file",
    "unit.cpp",
    "class Flag {\nprivate:\n  operator char() const;\n  void unusedHelper() {}\n};\n",
  ],
  [
    "a private one declared in a header",
    "unit.hpp",
    "class Flag {\nprivate:\n  operator char() const;\n  void unusedHelper() {}\n};\n",
  ],
  [
    "a public explicit one",
    "unit.cpp",
    "class Flag {\npublic:\n  explicit operator char() const { return 'a'; }\nprivate:\n  void unusedHelper() {}\n};\n",
  ],
  [
    "one defined out of line",
    "unit.cpp",
    "class Flag {\nprivate:\n  operator char() const;\n  void unusedHelper() {}\n};\nFlag::operator char() const { return 'a'; }\n",
  ],
  [
    "one defined without its class",
    "unit.cpp",
    "class Other {\n  void unusedHelper() {}\n};\nFlag::operator char() const { return 'a'; }\n",
  ],
])("find_dead_code does not report %s", async (_case, fileName, source) => {
  const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");
  const dir = await scratchFiles({ [fileName]: source });
  const result = parseContent(await handler({ path: dir })) as DeadCodeResult;
  const reported = [...result.dead_code, ...result.unreferenced_exports].map((item) => item.name);
  // The unused private method shows the scan reached the class members.
  expect(reported).toContain("unusedHelper");
  expect(reported.filter((name) => name.includes("operator"))).toEqual([]);
  expect(result.summary.scan_complete).toBe(true);
});

it("get_documentation_coverage names a conversion operator and joins it with its definition", async () => {
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");
  const dir = await scratchFiles({ "gadget.hpp": GADGET_HPP, "gadget.cpp": GADGET_CPP });
  const result = parseContent(await handler({ path: dir })) as DocumentationCoverageResult;
  // `Gadget::operator bool` in gadget.cpp is the header's declaration, not a second symbol.
  expect(result.undocumented_items.map((item) => [item.path, item.name, item.line])).toEqual([
    ["gadget.cpp", "N::Gadget::operator T&", 2],
    ["gadget.hpp", "operator bool", 4],
  ]);
});

it("get_documentation_coverage accepts a comment on a conversion operator", async () => {
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");
  const dir = await scratchFiles({
    "flag.hpp":
      "/** A flag. */\nstruct Flag {\n  /** Reads the flag. */\n  operator bool() const;\n  operator int() const;\n};\n",
  });
  const result = parseContent(await handler({ path: dir })) as DocumentationCoverageResult;
  expect(result.undocumented_items.map((item) => item.name)).toEqual(["operator int"]);
  expect(result.coverage).toMatchObject({ documented: 2, undocumented: 1 });
});

it("get_functions lists each conversion operator definition once", async () => {
  const handler = getToolHandler(registerFunctionsTool, "get_functions");
  const dir = await scratchFiles({ "widget.cpp": WIDGET_CPP });
  const result = parseContent(
    await handler({ path: join(dir, "widget.cpp") })
  ) as FunctionCountsResult;
  expect(result.files.flatMap((file) => file.functions.map((fn) => [fn.name, fn.line]))).toEqual([
    ["operator int", 5],
    ["operator long", 7],
    ["operator char", 9],
    ["unusedHelper", 11],
    ["Widget::operator bool", 13],
    ["Widget::operator short", 14],
  ]);
});

it("get_complexity_metrics counts each conversion operator definition once", async () => {
  const handler = getToolHandler(registerComplexityMetricsTool, "get_complexity_metrics");
  const dir = await scratchFiles({
    "branchy.cpp": `struct Flag {
  operator bool() const;
  operator int() const { return 1; }
};
Flag::operator bool() const {
  if (a) { if (b) { if (c) { if (d) { if (e) { if (f) { return true; } } } } } }
  if (g) return true;
  if (h) return true;
  if (i) return true;
  if (j) return true;
  if (k) return true;
  return false;
}
`,
  });
  const result = parseContent(await handler({ path: dir })) as ComplexityMetricsResult;
  const [file] = result.files;
  expect(file?.metrics.function_count).toBe(2);
  expect(file?.functions.map((fn) => [fn.name, fn.line])).toEqual([["Flag::operator bool", 5]]);
});
