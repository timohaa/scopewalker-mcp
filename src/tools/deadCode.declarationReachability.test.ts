import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";
import { cppLifecycleName } from "./deadCodeImplicit.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

it.each([
  [
    "keeps TS public, protected and abstract underscore members out of dead_code",
    "access.ts",
    "export abstract class A { public _a(){} protected _b(){} abstract _hook(): void; private _dead(){} }",
    ["_dead"],
    ["A"],
  ],
  [
    "keeps Java public and protected underscore methods out of dead_code",
    "Access.java",
    "public class Access { public void _a(){} protected void _b(){} private void _dead(){} }",
    ["_dead"],
    ["Access"],
  ],
  [
    "reports only private C++ underscore methods in classes and structs",
    "access.cpp",
    "class A { public: void _a(){} protected: void _b(){} private: void _dead(){} }; struct S { void _pub(){} private: void _sdead(){} };",
    ["_dead", "_sdead"],
    ["A", "S"],
  ],
  [
    "ignores shadowed CommonJS bindings when deciding export status",
    "shadow.js",
    "function plain(exports,module,require){ exports.a=1; module.exports={}; require('x'); } module.exportsHelper();",
    [],
    ["plain"],
  ],
  [
    "excludes C++ functions carrying used or unused attributes",
    "marked.cpp",
    "static int& ref(int& x) __attribute__((used)) {return x;} static void (*get_fn(void) __attribute__((unused)))(void) {return 0;} static void unused_fn() {}",
    ["unused_fn"],
    [],
  ],
  [
    "excludes Rust items inside attributed impls, attributed mods and extern blocks",
    "macros.rs",
    'struct A; #[pymethods] impl A { fn method(){} } #[wasm_bindgen] mod api {fn helper(){}} extern "C" { static X: i32; } fn ordinary(){}',
    ["ordinary"],
    [],
  ],
  [
    "handles Ruby compact classes, self.include mixins and string/array private lists",
    "compact.rb",
    `class Api::Unused; end
class Hooks
 self.include M
 private def callback; end
end
class Marked
 def a; end
 def b; end
 def c; end
 def d; end
 private "a", :"b", %i[c], ["d"]
end`,
    ["a", "b", "c", "d"],
    ["Api::Unused", "Hooks", "Marked"],
  ],
  [
    "reports private Python methods when the class base list is empty",
    "empty.py",
    "class Foo():\n    def _unused(self): pass",
    ["_unused"],
    ["Foo"],
  ],
  [
    "excludes only Go functions from entry-point and test-name conventions",
    "names.go",
    "package p\ntype TestShape struct{}\nconst main = 1\ntype T struct{}\nfunc (T) init() {}",
    ["init", "main"],
    ["TestShape"],
  ],
  [
    "excludes an attributed C++ constructor",
    "attributed.cpp",
    "class Box { Box [[deprecated]] (); };",
    [],
    ["Box"],
  ],
  [
    "scans uppercase .D.CTS declaration files without reporting candidates",
    "types.D.CTS",
    "interface Shape {}",
    [],
    [],
  ],
  [
    "treats named, type and default TS re-exports as unreferenced exports",
    "exports.ts",
    "function f() {} function g() {} type T = string; interface I {} export { f, T }; export type { I }; export default g;",
    [],
    ["I", "T", "f", "g"],
  ],
] as const)("%s", async (_label, file, source, dead, review) => {
  const path = await scratchFiles({ [file]: source });
  const result = parseContent(await handler({ path })) as DeadCodeResult;
  expect(result.summary.files_scanned).toBe(1);
  expect(result.summary.scan_complete).toBe(true);
  expect(result.dead_code.map((i) => i.name).sort()).toEqual(dead);
  expect(result.unreferenced_exports.map((i) => i.name).sort()).toEqual(review);
});

it.each([
  "template<> struct Box<int> { Box(); };",
  "struct Outer::Box { Box(); };",
  "struct Box { Box() [[attr]]; };",
  "struct Box { Box [[deprecated]] (); };",
])("recognizes the constructor in %s", async (source) => {
  const fn = await firstNodeOfType(source, "cpp", "function_declarator");
  expect(cppLifecycleName(fn)?.text).toBe("Box");
});
