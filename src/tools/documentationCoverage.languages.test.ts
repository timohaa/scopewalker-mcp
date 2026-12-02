import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

describe("documentationCoverage tool - C headers", () => {
  let testDir: string;
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

  beforeAll(async () => {
    testDir = await mkdtemp(join(tmpdir(), "scopewalker-doc-c-test-"));

    // C header file with JSDoc-style documentation
    await writeFile(
      join(testDir, "sample.h"),
      `/**
 * @file sample.h
 * @brief Sample header for testing
 */

#ifndef SAMPLE_H
#define SAMPLE_H

/**
 * Creates a new example.
 *
 * @param width  Width parameter
 * @param height Height parameter
 * @return       Pointer to example, or NULL on failure
 */
void *example_create(int width, int height);

/**
 * Destroys an example.
 *
 * @param ex Example to destroy (can be NULL)
 */
void example_destroy(void *ex);

// Regular comment, not a doc comment
void undocumented_func(void);

#endif // SAMPLE_H
`
    );

    // C header without documentation
    await writeFile(
      join(testDir, "nodocs.h"),
      `#ifndef NODOCS_H
#define NODOCS_H

int no_doc_func(int x);

void another_undoc(void);

#endif
`
    );
  });

  afterAll(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it("detects JSDoc documentation in C header files", async () => {
    const response = await handler({ path: testDir, extensions: [".h"] });
    const result = parseContent(response) as DocumentationCoverageResult;

    // example_create and example_destroy are documented, undocumented_func is not
    expect(result.coverage.documented).toBe(2);
    expect(result.coverage.undocumented).toBe(3); // undocumented_func + no_doc_func + another_undoc

    const sampleH = result.by_file.find((file) => file.path.endsWith("sample.h"));
    expect(sampleH?.documented).toBe(2);
    expect(sampleH?.undocumented).toBe(1);

    const nodocsH = result.by_file.find((file) => file.path.endsWith("nodocs.h"));
    expect(nodocsH?.documented).toBe(0);
    expect(nodocsH?.undocumented).toBe(2);
  });
});

describe("documentationCoverage tool - Python", () => {
  let testDir: string;
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

  beforeAll(async () => {
    testDir = await mkdtemp(join(tmpdir(), "scopewalker-doc-py-test-"));

    await writeFile(
      join(testDir, "sample.py"),
      `class Holder:
    """Holds things."""
    def bare_method(self): pass

def documented():
    '''Own documentation.'''
def bare_function(): pass

value = """multiline
"""
def after_string(): pass
`
    );
  });

  afterAll(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it("detects Python docstrings", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as DocumentationCoverageResult;

    expect(result.coverage).toEqual({ documented: 2, undocumented: 3, percentage: 40 });
    expect(result.undocumented_items.map((item) => item.name).sort()).toEqual([
      "after_string",
      "bare_function",
      "bare_method",
    ]);
  });
});

describe("documentationCoverage tool - Rust", () => {
  let testDir: string;
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

  beforeAll(async () => {
    testDir = await mkdtemp(join(tmpdir(), "scopewalker-doc-rs-test-"));

    await writeFile(
      join(testDir, "sample.rs"),
      `/// A documented function.
fn documented_fn() -> i32 {
    42
}

fn undocumented_fn() -> i32 {
    0
}

/// A documented struct.
struct DocumentedStruct {
    value: i32,
}
`
    );
  });

  afterAll(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it("detects Rust doc comments", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as DocumentationCoverageResult;

    // Only the functions count: the documented struct is not a documentable
    // symbol yet (docs/known-bugs.md, "Go and Rust type declarations").
    expect(result.coverage).toMatchObject({ documented: 1, undocumented: 1 });
    expect(result.undocumented_items.map((item) => item.name)).toEqual(["undocumented_fn"]);
  });
});

describe("documentationCoverage tool - Go", () => {
  let testDir: string;
  const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");

  beforeAll(async () => {
    testDir = await mkdtemp(join(tmpdir(), "scopewalker-doc-go-test-"));

    await writeFile(
      join(testDir, "sample.go"),
      `package sample

// DocumentedFunc is a documented function.
func DocumentedFunc() int {
	return 42
}

func undocumentedFunc() int {
	return 0
}

// Calculator provides calculation methods.
type Calculator struct {
	value int
}
`
    );
  });

  afterAll(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it("detects Go comments as documentation", async () => {
    const response = await handler({ path: testDir });
    const result = parseContent(response) as DocumentationCoverageResult;

    // Only the functions count: the documented struct is not a documentable
    // symbol yet (docs/known-bugs.md, "Go and Rust type declarations").
    expect(result.coverage).toMatchObject({ documented: 1, undocumented: 1 });
    expect(result.undocumented_items.map((item) => item.name)).toEqual(["undocumentedFunc"]);
  });
});
