import { describe, expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

/** Scans one fixture file and returns the whole coverage result. */
async function scan(fileName: string, source: string): Promise<DocumentationCoverageResult> {
  const path = await scratchFiles({ [fileName]: source });
  return parseContent(await handler({ path })) as DocumentationCoverageResult;
}

/** Lists undocumented items as name, type and line. */
function reported(result: DocumentationCoverageResult): [string, string, number][] {
  return result.undocumented_items.map((item) => [item.name, item.type, item.line]);
}

const CLASS_FIELDS = `/** A panel. */
class Panel {
  /** Handles a click. */
  handleClick = () => {};

  handleKey = () => {};

  /** Handles a hover. */
  handleHover = function doHover() {};

  handleBlur = function doBlur() {};

  count = 0;
}
`;

// A function bound to a class field or a variable is reported under the name
// it is bound to, with the comment above that binding as its documentation.
describe("documentationCoverage - functions bound to a class field", () => {
  it.each(["panel.js", "panel.ts"])("reports field functions by field name in %s", async (file) => {
    const result = await scan(file, CLASS_FIELDS);
    expect(reported(result)).toEqual([
      ["handleKey", "method", 6],
      ["handleBlur", "method", 11],
    ]);
    expect(result.coverage.documented).toBe(3);
  });
});

describe("documentationCoverage - generator and function expression bindings", () => {
  it.each(["flow.js", "flow.ts"])("counts function* and bound expressions in %s", async (file) => {
    const result = await scan(
      file,
      `/** Yields steps. */
function* steps() {}

function* bareSteps() {}

/** Runs. */
export const run = function () {};

const bareRun = function () {};

/** Yields pages. */
const pages = function* () {};

const barePages = function* () {};
`
    );
    expect(reported(result)).toEqual([
      ["bareSteps", "function", 4],
      ["bareRun", "function", 9],
      ["barePages", "function", 14],
    ]);
    expect(result.coverage.documented).toBe(3);
  });

  it("does not count an anonymous function passed as a callback", async () => {
    const result = await scan(
      "callbacks.js",
      `items.forEach(function () {});
items.forEach(function* () {});
`
    );
    expect(result.summary.total_symbols).toBe(0);
  });
});
