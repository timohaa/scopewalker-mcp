import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Scans one isolated source file through its directory and returns every finding's name. */
async function findingNames(file: string, source: string): Promise<string[]> {
  const dir = await scratchFiles({ [file]: source });
  const result = parseContent(await handler({ path: dir, limit: 100 })) as DeadCodeResult;
  expect(result.summary.files_scanned).toBe(1);
  return [...result.dead_code, ...result.unreferenced_exports].map((item) => item.name).sort();
}

// Each source declares unused names inside an executable body. Only the
// file-level names listed last may be reported.
it.each([
  [
    "a TS class static block",
    "staticBlock.ts",
    "export class Registry {\n  static {\n    function localFn() {}\n    class LocalClass {}\n  }\n}\n",
    ["Registry"],
  ],
  [
    "a JS class static block",
    "staticBlock.js",
    "export class Registry {\n  static {\n    function localFn() {}\n  }\n}\n",
    ["Registry"],
  ],
  [
    "a Java static initializer",
    "Registry.java",
    "public class Registry {\n  static {\n    class LocalClass {}\n  }\n}\n",
    ["Registry"],
  ],
  [
    "a Java instance initializer",
    "Registry.java",
    "public class Registry {\n  {\n    class LocalClass {}\n  }\n}\n",
    ["Registry"],
  ],
  [
    "a Java constructor",
    "Registry.java",
    "public class Registry {\n  public Registry() {\n    class LocalClass {}\n    record LocalRecord(int q) {}\n  }\n}\n",
    ["Registry"],
  ],
  [
    "a Java compact constructor",
    "Point.java",
    "public record Point(int x) {\n  public Point {\n    class LocalClass {}\n  }\n}\n",
    ["Point"],
  ],
  [
    "a Java lambda",
    "Registry.java",
    "public class Registry {\n  Runnable task = () -> { class LocalClass {} };\n}\n",
    ["Registry"],
  ],
  [
    "a C++ lambda",
    "lambda.cpp",
    "auto make = []() { struct LocalStruct { int x; }; return 0; };\nint main() { return make(); }\n",
    [],
  ],
  [
    "a Rust const block",
    "consts.rs",
    "pub const LIMIT: u32 = { fn local_fn() -> u32 { 1 } const LOCAL_CONST: u32 = 2; struct LocalStruct; 3 };\nfn main() {}\n",
    ["LIMIT"],
  ],
  [
    "a Rust static block",
    "statics.rs",
    "pub static LIMIT: u32 = { fn local_fn() -> u32 { 1 } 1 };\nfn main() {}\n",
    ["LIMIT"],
  ],
  [
    "a Rust blank const block",
    "blank.rs",
    "const _: () = { fn local_fn() {} struct LocalStruct; };\nfn main() {}\n",
    [],
  ],
] as const)("reports no declaration local to %s", async (_label, file, source, fileLevel) => {
  expect(await findingNames(file, source)).toEqual(fileLevel);
});
