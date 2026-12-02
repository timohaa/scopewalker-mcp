import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, afterAll, expect, it } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DocumentationCoverageResult } from "../types/index.js";
import { registerDocumentationCoverageTool } from "./documentationCoverage.js";

const handler = getToolHandler(registerDocumentationCoverageTool, "get_documentation_coverage");
let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "doc-attribution-"));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

it.each([
  {
    file: "bindings.ts",
    source: `/** first */
export const first: () =>
 number =
 () => 1, second = () => 2;
/** third */
const third = () => 3,
 fourth = () => 4,
 /** fifth */
 fifth = () => 5;`,
    total: 5,
    missing: ["second:function", "fourth:function"],
  },
  {
    file: "fields.ts",
    source: `/** C */
class C {
 /** field */
 ok = function inner() { function local() {} };
 bare = function alias() {};
}
const outside = function ordinary() {};`,
    total: 5,
    missing: ["local:function", "bare:method", "ordinary:function"],
  },
  {
    file: "comments.js",
    source: `/* plain
 /** marker */
function raw() {}
/**/
function empty() {}
/** docs */
const split =
 () => 1;`,
    total: 3,
    missing: ["raw:function", "empty:function"],
  },
  {
    file: "comments.go",
    source: `package example
/* A docs */
func A() {}
// B docs
func B() {} /* trailing
// marker */
func C() {}`,
    total: 3,
    missing: ["C:function"],
  },
  {
    file: "first.rb",
    source: `# Class docs
class Example
 # Method docs
 def first; end
 def second; end
end`,
    total: 3,
    missing: ["second:method"],
  },
  {
    file: "attributes.rs",
    source: `impl A {
 #[doc = "attached"] fn first() {}
 #[doc = "attached"]
 // detail
 #[inline]
 fn second() {}
 fn third() { fn local() {} }
}
impl Trait for A { fn required() {} }
//// banner
fn banner() {}
/**/
fn empty() {}
/*** ordinary */
fn stars() {}
/*! inner */
fn inner() {}
#[doc = "detached"]

fn detached() {}`,
    total: 10,
    missing: [
      "third:method",
      "local:function",
      "required:method",
      "banner:function",
      "empty:function",
      "stars:function",
      "inner:function",
      "detached:function",
    ],
  },
  {
    file: "types.cpp",
    source: `struct S {}; ///< trailing
class C {}; /**< trailing */
enum E { V }; ///< trailing
template<class T> struct Box {}; ///< trailing
/// Documented
struct D { int member(); ///< member
};
int bare();`,
    total: 7,
    missing: ["S:class", "C:class", "E:class", "Box:class", "bare:function"],
  },
])("attributes documentation to its owner in $file", async ({ file, source, total, missing }) => {
  const path = join(directory, file);
  await writeFile(path, source);
  const result = parseContent(await handler({ path })) as DocumentationCoverageResult;
  expect(result.summary.total_symbols).toBe(total);
  expect(result.undocumented_items.map(({ name, type }) => name + ":" + type).sort()).toEqual(
    missing.sort()
  );
});
