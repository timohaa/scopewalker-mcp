import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Exercises candidate discovery and reference counting together on one isolated source. */
async function scan(file: string, source: string): Promise<DeadCodeResult> {
  const dir = await mkdtemp(join(tmpdir(), "scopewalker-implicit-"));
  try {
    await writeFile(join(dir, file), source);
    return parseContent(await handler({ path: dir })) as DeadCodeResult;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

it.each([
  [
    "sample.ts",
    "export class Widget {private constructor() {} static make(){return new Widget()} private unused() {} }",
    ["unused"],
    [],
  ],
  [
    "Utility.java",
    "class Utility { private Utility() {} private void unused() {} }",
    ["Utility", "unused"],
    [],
  ],
  [
    "Factory.java",
    "class Factory { private Factory() {} public static Factory make(){ return new Factory(); } }",
    [],
    [],
  ],
  [
    "Child.java",
    "class Child extends Parent { void hook() {} private void unused() {} static void helper() {} }",
    ["Child", "helper", "unused"],
    [],
  ],
  [
    "sample.cpp",
    "class W { W() {} ~W() {} bool operator==(const W&) const {return true;} void operatorHelper() {} public: bool same(const W& w) const {return *this == w;} };",
    ["operatorHelper"],
    [],
  ],
  [
    "widget.rb",
    "class Widget\n private def inline_unused; end\n def helper; end\n def used; end\n private :helper, :used\n def call; send(:used); end\n private\n def initialize; end\nend\nWidget.new",
    ["helper", "inline_unused"],
    [],
  ],
  ["sample.go", "package p\nconst input = 1\nconst _ = input\nconst _unused = 2", ["_unused"], []],
  [
    "blank.go",
    "package p\ntype T struct{}\nfunc _() {}\ntype _ struct{}\nfunc (T) _() {}\nfunc unused() T { return T{} }",
    ["unused"],
    [],
  ],
  [
    "hooks.ts",
    "import { Transform } from 'node:stream';\nexport class Detector extends Transform { _flush(): void {} #unusedHash(): void {} }",
    ["#unusedHash"],
    ["Detector"],
  ],
  [
    "hooks.js",
    "import { Transform } from 'node:stream';\nexport class Detector extends Transform { _flush() {} #unusedHash() {} static #unusedStatic() {} #used() {} run() { this.#used(); } }",
    ["#unusedHash", "#unusedStatic"],
    ["Detector"],
  ],
  ["templatedPrivate.cpp", "class Box { template <typename T> Box(T) {} };", [], ["Box"]],
  [
    "templatedPublic.cpp",
    "struct Box { template <typename T> explicit Box(T) {} template <typename T> Box(T, T); };",
    [],
    ["Box"],
  ],
  [
    "Point.java",
    "record Point(int x, int y) { Point { if (x < 0) throw new IllegalArgumentException(); } }",
    ["Point"],
    [],
  ],
  [
    "sample.rs",
    "const INPUT: i32 = 1; const _: i32 = INPUT; const _unused: () = ();",
    ["_unused"],
    [],
  ],
] as const)("classifies implicit declarations in %s", async (file, source, dead, review) => {
  const result = await scan(file, source);
  expect(result.summary.scan_complete).toBe(true);
  expect(result.dead_code.map((item) => item.name).sort()).toEqual(dead);
  expect(result.unreferenced_exports.map((item) => item.name).sort()).toEqual(review);
  if (file === "widget.rb")
    expect(result.dead_code).toContainEqual({
      file,
      line: 2,
      type: "method",
      name: "inline_unused",
    });
  if (file === "Utility.java")
    expect(result.dead_code).toContainEqual({ file, line: 1, type: "class", name: "Utility" });
});

it.each(["ipp", "INL", "tpp"])("treats .%s as an included implementation", async (ext) => {
  const result = await scan(
    "file." + ext,
    "static inline int helper(){return 1;} class Widget {void unused() {} };"
  );
  expect(result.dead_code).toEqual([]);
  expect(result.unreferenced_exports.map((item) => item.name).sort()).toEqual([
    "Widget",
    "helper",
    "unused",
  ]);
});

it.each([
  ['// ##\n#define TEXT "##"', true],
  ['#define TEXT R"tag(##)tag"', true],
  ["#define JOIN(a,b) a /* ## */ ## b", false],
  ["#define JOIN(a,b) a \\" + "\n## b", false],
  ["#define JOIN(a,b) 1'000 + a ## b + 2'000", false],
  ["#define TEXT 1'000 + '##' + 2'000", true],
])("recognizes token pasting in %s", async (directive, report) => {
  const result = await scan("macro.cpp", directive + "\nstatic int unused(){return 1;}\n");
  expect(result.dead_code.map((item) => item.name)).toEqual(report ? ["unused"] : []);
});

it("retains an ordinary Java method named after its class", async () => {
  const result = await scan(
    "Utility.java",
    "class Utility { private Utility() {} private void Utility() {} }"
  );
  expect(result.dead_code.map(({ type, name }) => [type, name])).toEqual([
    ["class", "Utility"],
    ["method", "Utility"],
  ]);
});

it("reports an unused C++ class with only lifecycle declarations", async () => {
  const result = await scan("unused.cpp", "class Widget { Widget() {} ~Widget() {} };");
  expect(result.dead_code).toEqual([]);
  expect(result.unreferenced_exports).toEqual([
    { file: "unused.cpp", line: 1, type: "class", name: "Widget" },
  ]);
});
