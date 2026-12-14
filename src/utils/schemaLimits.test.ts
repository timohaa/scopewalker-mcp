import { describe, expect, it } from "vitest";
import {
  maxFilesSchema,
  maxDepthSchema,
  limitSchema,
  ignorePatternsSchema,
  extensionsSchema,
} from "./schemaLimits.js";

describe("boundedInt schemas", () => {
  const schemas = [
    ["maxFilesSchema", maxFilesSchema, 10_000],
    ["maxDepthSchema", maxDepthSchema, 64],
    ["limitSchema", limitSchema, 5_000],
  ] as const;

  it.each(
    schemas.flatMap(([name, schema, ceiling]) => [
      [name, "an in-range value", true, schema, ceiling - 1],
      [name, "the ceiling itself", true, schema, ceiling],
      [name, "a value one above the ceiling", false, schema, ceiling + 1],
      [name, "undefined", true, schema, undefined],
    ])
  )("%s given %s accepts it: %s", (_name, _case, expected, schema, value) => {
    expect(schema.safeParse(value).success).toBe(expected);
  });
});

it.each([
  ["an in-range array", ["node_modules", "dist"]],
  ["undefined", undefined],
  ["a slash-anchored multi-segment pattern", ["/Users/you/project/vendor"]],
  ["a relative glob pattern that merely mentions vendor", ["**/vendor/**", "vendor"]],
])("ignorePatternsSchema accepts %s", (_case, patterns) => {
  expect(ignorePatternsSchema.safeParse(patterns).success).toBe(true);
});

it.each([
  [
    "an array one above the max length",
    Array.from({ length: 101 }, (_, i) => `pattern-${String(i)}`),
  ],
  ["an unexpanded ~ home-directory pattern", ["~/project/vendor"]],
  ...["C:/project/vendor", "C:\\project\\vendor", "\\\\server\\share", "//server/share"].map(
    (pattern) => [`filesystem pattern ${pattern}`, [pattern]] as [string, string[]]
  ),
])("ignorePatternsSchema rejects %s", (_case, patterns) => {
  expect(ignorePatternsSchema.safeParse(patterns).success).toBe(false);
});

it.each([
  ["plain extension tokens with or without a leading dot", ["ts", ".tsx"], true],
  ["undefined", undefined, true],
  ["a token carrying glob/path syntax", ["ts,../x"], false],
])("extensionsSchema given %s accepts it: %s", (_case, extensions, expected) => {
  expect(extensionsSchema.safeParse(extensions).success).toBe(expected);
});
