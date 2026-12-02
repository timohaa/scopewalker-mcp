import { describe, expect, it } from "vitest";
import {
  maxFilesSchema,
  maxDepthSchema,
  limitSchema,
  ignorePatternsSchema,
  extensionsSchema,
} from "./schemaLimits.js";

describe("boundedInt schemas", () => {
  const cases = [
    { name: "maxFilesSchema", schema: maxFilesSchema, ceiling: 10_000 },
    { name: "maxDepthSchema", schema: maxDepthSchema, ceiling: 64 },
    { name: "limitSchema", schema: limitSchema, ceiling: 5_000 },
  ];

  for (const { name, schema, ceiling } of cases) {
    describe(name, () => {
      it("accepts an in-range value", () => {
        expect(schema.safeParse(ceiling - 1).success).toBe(true);
      });

      it("accepts the ceiling itself", () => {
        expect(schema.safeParse(ceiling).success).toBe(true);
      });

      it("rejects a value one above the ceiling", () => {
        expect(schema.safeParse(ceiling + 1).success).toBe(false);
      });

      it("accepts undefined", () => {
        expect(schema.safeParse(undefined).success).toBe(true);
      });
    });
  }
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
