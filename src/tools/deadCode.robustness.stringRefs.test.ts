import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Runs the tool over a single file and returns the parsed result. */
async function scanFile(path: string): Promise<DeadCodeResult> {
  const response = await handler({ path, limit: 100 });
  return parseContent(response) as DeadCodeResult;
}

/**
 * A name spelled only inside a string is exactly the kind of reflection Python,
 * Ruby, Java and JS all support, so the tool must count it rather than raise a
 * false alarm on the declaration it names.
 */
describe("find_dead_code - string-based reference guards", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "scopewalker-dead-strrefs-"));

    await writeFile(
      join(dir, "getattr.py"),
      `def helper():
    return 1


getattr(obj, "helper")
`
    );

    await writeFile(
      join(dir, "send.rb"),
      `def target
  1
end

obj.send(:target)
`
    );

    await writeFile(
      join(dir, "bracket.ts"),
      `function target() {
  return 1;
}

obj["target"];
`
    );

    await writeFile(
      join(dir, "dunderAll.py"),
      `def target():
    return 1


__all__ = ["target"]
`
    );

    await writeFile(
      join(dir, "Reflect.java"),
      `class Widget {}

class Loader {
  void load() {
    Class.forName("Widget");
  }
}
`
    );
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each([
    ['a Python getattr(o, "name") string', "getattr.py", "helper"],
    ["a Ruby send(:name) symbol", "send.rb", "target"],
    ['a JS obj["name"] bracket access', "bracket.ts", "target"],
    ["a Python __all__ string entry", "dunderAll.py", "target"],
    ['a Java Class.forName("Name") string', "Reflect.java", "Widget"],
  ] as const)("counts %s as a reference", async (_label, file, name) => {
    const result = await scanFile(join(dir, file));
    const findings = [...result.dead_code, ...result.unreferenced_exports];
    expect(result.summary.symbols_checked).toBeGreaterThanOrEqual(1);
    expect(findings.some((item) => item.name === name)).toBe(false);
  });
});
