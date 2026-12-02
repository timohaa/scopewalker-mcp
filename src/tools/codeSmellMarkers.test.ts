import { describe, expect, it } from "vitest";
import { getComments } from "../lib/treeSitter.js";
import type { CodeSmellType } from "../types/index.js";
import { detectSmellsInComments } from "./codeSmellMarkers.js";

describe("detectSmellsInComments - text truncation", () => {
  it("truncates comment text longer than the max length", () => {
    const longWord = "a".repeat(250);
    const comments = [{ startLine: 1, endLine: 1, text: `// TODO: ${longWord}` }];

    const smells = detectSmellsInComments(comments, "sample.ts", ["todo"], true);

    expect(smells[0]?.text.endsWith("...")).toBe(true);
    expect(smells[0]?.text.length).toBe(203); // 200 chars + "..."
  });
});

describe("detectSmellsInComments - marker vs. prose (H4)", () => {
  const types: CodeSmellType[] = ["todo", "fixme", "hack", "xxx", "bug", "unused", "deprecated"];

  it.each([
    // repro-go-java/prose.go
    ["prose.go", ["// This fixes a rounding bug in the unused path."]],
    // findings-ts.md B2 / repro-ts/sm/b.ts: lowercase or mixed-case marker words
    ["b.ts", ["// this is a workaround to hack around the limitation"]],
    ["b.ts", ["// we do not use the unused variable here"]],
    ["b.ts", ["// a todo list component"]],
    ["b.ts", ["// avoid the bug that Safari has"]],
    ["b.ts", ["// Deprecated APIs are removed in v2"]],
    ["flags.ts", ["// pass --no-xxx to disable it"]],
    ["config.py", ["# example: #token=xxx"]],
    // The lowercase form counts only at the very start of the comment.
    ["a.ts", ["// please todo: x"]],
  ])("does not flag a marker word in %s prose: %s", (file, texts) => {
    const comments = texts.map((text, i) => ({ startLine: i + 1, endLine: i + 1, text }));

    expect(detectSmellsInComments(comments, file, types, false)).toEqual([]);
  });

  it("flags uppercase markers followed by a colon, a paren, or a dash", () => {
    const comments = [
      { startLine: 1, endLine: 1, text: "// TODO: refactor this" },
      { startLine: 2, endLine: 2, text: "// TODO(alice): refactor this" },
      { startLine: 3, endLine: 3, text: "// FIXME - handle the edge case" },
    ];

    const smells = detectSmellsInComments(comments, "a.ts", ["todo", "fixme"], false);

    expect(smells).toEqual([
      { path: "a.ts", line: 1, type: "todo", text: "<redacted>" },
      { path: "a.ts", line: 2, type: "todo", text: "<redacted>" },
      { path: "a.ts", line: 3, type: "fixme", text: "<redacted>" },
    ]);
  });

  it("flags the lowercase marker form only at the very start of the comment, followed by a colon", () => {
    const comments = [{ startLine: 1, endLine: 1, text: "// todo: x" }];

    expect(detectSmellsInComments(comments, "a.ts", ["todo"], false)).toEqual([
      { path: "a.ts", line: 1, type: "todo", text: "<redacted>" },
    ]);
  });

  it("reports the line the marker is actually on, not the comment's start line (L8)", () => {
    const comments = [
      {
        startLine: 10,
        endLine: 13,
        text: "/*\n * some notes\n * TODO: fix this later\n */",
      },
    ];

    const smells = detectSmellsInComments(comments, "a.ts", ["todo"], false);

    expect(smells).toEqual([{ path: "a.ts", line: 12, type: "todo", text: "<redacted>" }]);
  });
});

it("recognizes block terminators and Rust inner doc markers at their source lines", async () => {
  const comments = await getComments(
    "//! todo: x\n//! please todo: x\n/* TODO */\n/* multi\n * FIXME */\n// TODO */\n",
    "rust"
  );
  expect(
    detectSmellsInComments(comments, "a.rs", ["todo", "fixme"], true, "rust").map(
      ({ line, text }) => [line, text]
    )
  ).toEqual([
    [1, "//! todo: x"],
    [3, "/* TODO */"],
    [5, "/* multi\n * FIXME */"],
  ]);
});

it("reads lowercase markers after a Rust inner block doc opener", async () => {
  const comments = await getComments(
    "/*! todo: x */\n/*! please todo: x */\n/*!\n * todo: not the first line\n */\n",
    "rust"
  );
  expect(
    detectSmellsInComments(comments, "a.rs", ["todo"], true, "rust").map(({ line, text }) => [
      line,
      text,
    ])
  ).toEqual([[1, "/*! todo: x */"]]);
});

it.each(["rust", "typescript"] as const)(
  "recognizes a marker before a multi-star block closer in %s",
  async (grammar) => {
    const comments = await getComments(
      "/** TODO **/\n/* multi\n * FIXME ***/\n/***/\n/**/\n",
      grammar
    );
    expect(
      detectSmellsInComments(comments, "a", ["todo", "fixme"], false, grammar).map(
        ({ line, type }) => [line, type]
      )
    ).toEqual([
      [1, "todo"],
      [3, "fixme"],
    ]);
  }
);

it("reports a marker once when the requested types repeat", () => {
  const comments = [{ startLine: 1, endLine: 1, text: "// TODO: x" }];

  expect(detectSmellsInComments(comments, "a.ts", ["todo", "todo"], false)).toEqual([
    { path: "a.ts", line: 1, type: "todo", text: "<redacted>" },
  ]);
});
