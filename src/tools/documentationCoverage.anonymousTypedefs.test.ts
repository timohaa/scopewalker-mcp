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

/** Names reported as undocumented, in scan order. */
function names(result: DocumentationCoverageResult): string[] {
  return result.undocumented_items.map((item) => item.name);
}

// `typedef struct { ... } Point;` defines a record whose only name is the typedef's.
describe("documentationCoverage - anonymous C records named by a typedef", () => {
  it("counts an anonymous struct, enum and union under the typedef name", async () => {
    const result = await scan(
      "shapes.c",
      `typedef struct { int x; } Point;

typedef enum { MODE_A, MODE_B } Mode;

typedef union { int i; float f; } Value;
`
    );
    expect(result.undocumented_items.map((item) => [item.name, item.type, item.line])).toEqual([
      ["Point", "class", 1],
      ["Mode", "class", 3],
      ["Value", "class", 5],
    ]);
    expect(result.summary.total_symbols).toBe(3);
  });

  it("credits each Doxygen form placed on the typedef", async () => {
    const result = await scan(
      "documented.c",
      `/** A point. */
typedef struct { int x; } Point;

/// A mode.
typedef enum { MODE_A, MODE_B } Mode;

/*! A value. */
typedef union {
  int i;
  float f;
} Value;

//! A pair.
typedef struct { int a; int b; } Pair, *PairPtr;
`
    );
    expect(names(result)).toEqual([]);
    expect(result.coverage).toMatchObject({ documented: 4, undocumented: 0 });
  });

  it("credits a trailing Doxygen comment on the typedef's last line only to that typedef", async () => {
    const result = await scan(
      "trailing.c",
      `typedef struct { int x; } Point; ///< A point.
typedef struct { int w; } Size;

typedef enum {
  MODE_A,
  MODE_B
} Mode; /**< A mode. */

struct Config { int x; } config; ///< The active configuration.
`
    );
    expect(names(result)).toEqual(["Size", "Config"]);
  });

  it("does not credit a plain comment or one separated by a blank line", async () => {
    const result = await scan(
      "plain.c",
      `// A point.
typedef struct { int x; } Point;

/** A mode. */

typedef enum { MODE_A } Mode;
`
    );
    expect(names(result)).toEqual(["Point", "Mode"]);
  });

  it("counts a typedef in a C++ header once and credits its comment", async () => {
    const result = await scan(
      "api.hpp",
      `namespace geo {
/// A point.
typedef struct { int x; } Point;

typedef struct { int w; } Size;
}
`
    );
    expect(names(result)).toEqual(["Size"]);
    expect(result.summary.total_symbols).toBe(2);
  });

  it("joins a typedef repeated in two headers into one symbol", async () => {
    const path = await scratchFiles({
      "a.h": "/** A point. */\ntypedef struct { int x; } Point;\n",
      "b.h": "typedef struct { int x; } Point;\n",
    });
    const result = parseContent(await handler({ path })) as DocumentationCoverageResult;
    expect(names(result)).toEqual([]);
    expect(result.summary.total_symbols).toBe(1);
  });
});

// `typedef struct { ... } *Handle;` defines a record that only the alias can name.
describe("documentationCoverage - anonymous C records behind a pointer or array typedef", () => {
  it("names the typedef after its plain declarator, not a pointer alias listed first", async () => {
    const result = await scan("alias.c", "typedef struct { int x; } *NodePtr, Node;\n");
    expect(names(result)).toEqual(["Node"]);
  });

  it.each(["wrapped.c", "wrapped.cpp"])(
    "counts each record under its alias in %s",
    async (file) => {
      const result = await scan(
        file,
        `typedef struct { int x; } *Handle;

typedef struct { int x; } Row[4];

typedef union { int i; float f; } *const Slot;

typedef enum { RED, GREEN } (*Palette)[2];

typedef struct { int x; } **Deep, *Shallow;
`
      );
      expect(result.undocumented_items.map((item) => [item.name, item.type, item.line])).toEqual([
        ["Handle", "class", 1],
        ["Row", "class", 3],
        ["Slot", "class", 5],
        ["Palette", "class", 7],
        ["Deep", "class", 9],
      ]);
      expect(result.summary.total_symbols).toBe(5);
    }
  );

  it("credits a Doxygen comment above the typedef or trailing its last line", async () => {
    const result = await scan(
      "documented.c",
      `/** A handle. */
typedef struct { int x; } *Handle;

/// A row.
typedef struct {
  int x;
} Row[4];

typedef struct { int x; } *Cursor; ///< A cursor.
typedef struct { int y; } *Bare;

typedef struct {
  int x;
} Grid[2][2]; /**< A grid. */
`
    );
    expect(names(result)).toEqual(["Bare"]);
    expect(result.coverage).toMatchObject({ documented: 4, undocumented: 1 });
  });

  it("does not count function-pointer typedefs or typedefs of named and non-record types", async () => {
    const result = await scan(
      "uncounted.c",
      `typedef struct { int x; } (*Factory)(void);

typedef struct { int x; } *(*Maker)(int);

typedef struct { int x; } (*Table[4])(void);

typedef int (*Callback)(int);

typedef struct Impl *Opaque;

typedef int *IntPtr;

typedef int Matrix[3][3];
`
    );
    expect(names(result)).toEqual([]);
    expect(result.summary.total_symbols).toBe(0);
  });
});

describe("documentationCoverage - anonymous C records without a type name", () => {
  it("does not count a variable's record or an anonymous member", async () => {
    const result = await scan(
      "anonymous.c",
      `struct { int x; } origin;

enum { LIMIT = 4 };

/** Outer. */
struct Outer {
  struct { int a; } inner;
  union { int i; float f; };
};
`
    );
    expect(names(result)).toEqual([]);
    expect(result.summary.total_symbols).toBe(1);
  });
});
