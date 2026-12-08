import { expect, it } from "vitest";
import { inventoryItems, methodNames, exportFlags } from "../testUtils/inventoryItems.js";

it("keeps qualified enum names and omits unnamed enums", async () => {
  const items = await inventoryItems(
    "enums.cpp",
    "enum : int { A }; enum : MyBase { C }; enum class Outer::Status : MyBase { Ok }; enum class Outer::Color { Red };"
  );
  expect(items.map((i) => i.name)).toEqual(["Outer::Status", "Outer::Color"]);
});

it("tracks methods and access in each preprocessor branch", async () => {
  const items = await inventoryItems(
    "members.hpp",
    `class A {
#ifdef FIRST
public:
void a();
#elif SECOND
protected:
void b() {}
#else
void c();
#endif
};`
  );
  expect(items.map((i) => i.name)).toEqual(["A"]);
  expect(items[0]?.methods?.map((m) => [m.name, m.visibility])).toEqual([
    ["a", "public"],
    ["b", "protected"],
    ["c", "private"],
  ]);
});

it("resolves absolute names and both spellings of inline namespaces", async () => {
  const items = await inventoryItems(
    "owners.cpp",
    `namespace app {
inline namespace v1 { struct Widget { void draw(); void clear(); }; }
void Widget::draw() {}
void v1::Widget::clear() {}
void ::Widget::draw() {}
}`
  );
  expect(items.map((i) => i.name)).toEqual(["Widget", "::Widget::draw"]);
});

it("keeps Python methods under their class across branches", async () => {
  const items = await inventoryItems(
    "branches.py",
    `class A:
    if flag:
        def run(self): pass
    try:
        pass
    except Error:
        @override
        def fail(self): pass
    match mode:
        case 1:
            def match_one(self): pass`
  );
  expect(items.map((i) => i.name)).toEqual(["A"]);
  expect(methodNames(items, "A")).toEqual(["run", "fail", "match_one"]);
});

it("distinguishes static members and collapses abstract overloads", async () => {
  const items = await inventoryItems(
    "ambient.ts",
    "declare abstract class A { static create(): A; create(): A; abstract load(x: number): void; abstract load(x: string): void; }"
  );
  expect(methodNames(items, "A")).toEqual(["create", "create", "load"]);
});

it("resolves a CommonJS ambient function without exposing global bindings", async () => {
  const items = await inventoryItems(
    "ambient.cts",
    "declare global { var g: number; } declare function amb(): void; module.exports = amb;"
  );
  expect(exportFlags(items)).toEqual([["amb", true]]);
});

it("applies Ruby visibility to guarded definitions and matching branches", async () => {
  const items = await inventoryItems(
    "branch.rb",
    `class A
  private()
  def guarded; end rescue nil
  self.protected
  begin; def wrapped; end; end if FLAG
  self.public()
  if FLAG
    def bar; end
  else
    def bar; end
  end
  private :bar
end`
  );
  expect(items[0]?.methods?.map((m) => [m.name, m.visibility])).toEqual([
    ["guarded", "private"],
    ["wrapped", "protected"],
    ["bar", "private"],
    ["bar", "private"],
  ]);
});
