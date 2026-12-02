import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { CodeInventoryResult, MethodVisibility } from "../types/index.js";
import { registerCodeInventoryTool } from "./codeInventory.js";

/**
 * Ruby's secondary ways to define a member or set its visibility: a class method
 * written on the class constant, a `def` under a modifier conditional or a
 * `case`, and visibility calls that name methods with strings or arrays.
 */

const handler = getToolHandler(registerCodeInventoryTool, "get_code_inventory");

/** Lists one class's methods as [name, visibility] pairs in source order. */
async function membersOf(source: string, className: string): Promise<[string, MethodVisibility][]> {
  const dir = await scratchFiles({ "subject.rb": source });
  const response = await handler({ path: join(dir, "subject.rb"), include_private: true });
  const result = parseContent(response) as CodeInventoryResult;
  const item = result.inventory.flatMap((file) => file.items).find((i) => i.name === className);
  return (item?.methods ?? []).map((method) => [method.name, method.visibility]);
}

describe("codeInventory - Ruby class methods defined on the class constant", () => {
  it("applies private_class_method to def ClassName.method", async () => {
    const members = await membersOf(
      `class Registry
  def Registry.build
  end

  def Registry.open
  end

  private_class_method :build
end
`,
      "Registry"
    );

    expect(members).toEqual([
      ["build", "private"],
      ["open", "public"],
    ]);
  });

  it("matches the last segment of a compactly scoped class name", async () => {
    const members = await membersOf(
      `class App::Registry
  def Registry.build
  end

  private_class_method :build
end
`,
      "App::Registry"
    );

    expect(members).toEqual([["build", "private"]]);
  });

  it("leaves a method defined on another object public", async () => {
    const members = await membersOf(
      `class Registry
  def Other.build
  end

  def build
  end

  private_class_method :build
end
`,
      "Registry"
    );

    expect(members).toEqual([
      ["build", "public"],
      ["build", "public"],
    ]);
  });
});

describe("codeInventory - Ruby conditional definitions", () => {
  it("lists a def under a modifier conditional with its section visibility", async () => {
    const members = await membersOf(
      `class Proxy
  def fast
  end if FAST

  private

  def slow
  end unless FAST

  private_class_method def self.inline
  end if FAST
end
`,
      "Proxy"
    );

    expect(members).toEqual([
      ["fast", "public"],
      ["slow", "private"],
      ["inline", "private"],
    ]);
  });

  it("does not let a conditional visibility call change the section or earlier methods", async () => {
    const members = await membersOf(
      `class Proxy
  def before
  end

  private if STRICT
  private :before if STRICT

  def after
  end
end
`,
      "Proxy"
    );

    expect(members).toEqual([
      ["before", "public"],
      ["after", "public"],
    ]);
  });
});

describe("codeInventory - Ruby definitions inside a case", () => {
  it("lists defs in every branch of a case and confines visibility to its branch", async () => {
    const members = await membersOf(
      `class Proxy
  case MODE
  when :a
    private

    def in_when
    end
  when :b then def in_then; end
  else
    def in_else
    end
  end

  case SHAPE
  in [x]
    def in_pattern
    end
  end

  def after
  end
end
`,
      "Proxy"
    );

    expect(members).toEqual([
      ["in_when", "private"],
      ["in_then", "public"],
      ["in_else", "public"],
      ["in_pattern", "public"],
      ["after", "public"],
    ]);
  });

  it("does not list a case-branch def as a top-level function", async () => {
    const dir = await scratchFiles({
      "subject.rb": `class Proxy
  case MODE
  when :a
    def in_when
    end
  end

  def fast
  end if FAST
end
`,
    });
    const response = await handler({ path: join(dir, "subject.rb"), include_private: true });
    const result = parseContent(response) as CodeInventoryResult;

    expect(result.summary.total_functions).toBe(0);
    expect(result.summary.total_methods).toBe(2);
  });
});

describe("codeInventory - Ruby visibility call arguments", () => {
  it("reads names from strings, quoted symbols and array literals", async () => {
    const members = await membersOf(
      `class Marked
  def a; end
  def b; end
  def c; end
  def d; end
  def e; end
  def f; end
  def g; end
  def h; end
  def untouched; end

  private %i[a b]
  protected "c"
  private :"d"
  private [:e, "f"]
  protected %w[g h]
end
`,
      "Marked"
    );

    expect(members).toEqual([
      ["a", "private"],
      ["b", "private"],
      ["c", "protected"],
      ["d", "private"],
      ["e", "private"],
      ["f", "private"],
      ["g", "protected"],
      ["h", "protected"],
      ["untouched", "public"],
    ]);
  });

  it("skips a name built by interpolation or passed through a splat", async () => {
    const members = await membersOf(
      `class Marked
  def a; end
  def b; end
  def c; end

  private "#{PREFIX}a"
  private :"#{PREFIX}b"
  private(*NAMES)
end
`,
      "Marked"
    );

    expect(members).toEqual([
      ["a", "public"],
      ["b", "public"],
      ["c", "public"],
    ]);
  });
});
