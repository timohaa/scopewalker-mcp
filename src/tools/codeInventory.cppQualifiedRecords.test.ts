import { describe, expect, it } from "vitest";
import { inventoryItems, methodNames } from "../testUtils/inventoryItems.js";

/**
 * C++ records named by more than an identifier (`class Outer::Inner`,
 * `class Box<int>`) and the out-of-line member definitions that belong to a
 * record declared in the same file.
 */

describe("codeInventory - C++ qualified and specialized records", () => {
  it("lists a nested class defined out of line under its qualified name", async () => {
    const items = await inventoryItems(
      "nested.cpp",
      `class Outer {
  class Inner;
public:
  void outer();
};
class Outer::Inner {
public:
  void inner();
};
void Outer::Inner::inner() {}
`
    );

    expect(items.map((item) => [item.name, item.type, item.line])).toEqual([
      ["Outer", "class", 1],
      ["Outer::Inner", "class", 6],
    ]);
    expect(methodNames(items, "Outer::Inner")).toEqual(["inner"]);
  });

  it("lists a template specialization beside its primary template", async () => {
    const items = await inventoryItems(
      "box.cpp",
      `template <typename T> class Box {
public:
  void get();
};
template <> class Box<int> {
public:
  void getInt();
};
template <> void Box<int>::getInt() {}
`
    );

    expect(items.map((item) => [item.name, item.type, item.line])).toEqual([
      ["Box", "class", 1],
      ["Box<int>", "class", 5],
    ]);
    expect(methodNames(items, "Box<int>")).toEqual(["getInt"]);
  });

  it("drops the out-of-line member of a specialization that is the only Box in the file", async () => {
    const items = await inventoryItems(
      "box.cpp",
      `template <> class Box<int> {
public:
  void getInt();
};
template <> void Box<int>::getInt() {}
`
    );

    expect(items.map((item) => item.name)).toEqual(["Box<int>"]);
  });

  it("does not take a qualified or templated return type for a record", async () => {
    const items = await inventoryItems(
      "returns.cpp",
      `struct Outer::Inner make();
Box<int> build() { return Box<int>(); }
`
    );

    expect(items.map((item) => [item.name, item.type])).toEqual([["build", "function"]]);
  });
});

describe("codeInventory - C++ out-of-line members", () => {
  it("finds the record from inside a nested namespace definition", async () => {
    const items = await inventoryItems(
      "nested_ns.cpp",
      `namespace app { class Widget { public: void draw(); void size(); }; }
namespace app::detail { void Widget::draw() {} }
namespace app::detail { void Other::draw() {} }
`
    );

    expect(items.map((item) => item.name)).toEqual(["Widget", "Other::draw"]);
  });

  it("matches a record declared in `namespace A::B` from each spelling of the scope", async () => {
    const items = await inventoryItems(
      "nested_ns.cpp",
      `namespace app::ui { class Widget { public: void draw(); }; }
void app::ui::Widget::draw() {}
namespace app { void ui::Widget::draw() {} }
namespace app { namespace ui { void Widget::draw() {} } }
`
    );

    expect(items.map((item) => item.name)).toEqual(["Widget"]);
  });

  it("drops the member of an underscore-named record when private symbols are hidden", async () => {
    const items = await inventoryItems(
      "impl.cpp",
      `namespace app { class _Impl { public: void run(); }; }
void app::_Impl::run() {}
void app::free() {}
`,
      false
    );

    expect(items.map((item) => item.name)).toEqual(["app::free"]);
  });

  it("keeps a globally qualified definition whose record sits in a namespace", async () => {
    const items = await inventoryItems(
      "global.cpp",
      `namespace app { class Widget { public: void draw(); }; }
class Gadget { public: void spin(); };
void ::Widget::draw() {}
void ::Gadget::spin() {}
`
    );

    expect(items.map((item) => item.name)).toEqual(["Widget", "Gadget", "::Widget::draw"]);
  });

  it("resolves members through reopened and partially spelled inline namespaces", async () => {
    const items = await inventoryItems(
      "versions.cpp",
      `namespace app {
 inline namespace v1 { inline namespace detail {} }
 namespace v1 { namespace detail { struct Widget {}; } }
 void Widget::one() {}
 void detail::Widget::two() {}
 void v1::Widget::three() {}
 void v1::detail::Widget::four() {}
 void Missing::five() {}
 }`
    );
    expect(items.map((i) => i.name)).toEqual(["Widget", "Missing::five"]);
  });
});
