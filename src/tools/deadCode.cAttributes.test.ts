import { expect, it } from "vitest";
import { scratchFiles } from "../testUtils/scratchDir.js";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Scans one isolated source file and returns every finding's name. */
async function findingNames(file: string, source: string): Promise<string[]> {
  const dir = await scratchFiles({ [file]: source });
  const result = parseContent(await handler({ path: dir, limit: 100 })) as DeadCodeResult;
  expect(result.summary.files_scanned).toBe(1);
  return [...result.dead_code, ...result.unreferenced_exports].map((item) => item.name).sort();
}

// Every source also declares `plain`, which carries no attribute and must stay
// reported, so a scan that found nothing at all cannot pass.
it.each([
  ["before the specifiers", "a.c", "__attribute__((constructor)) static void setup(void) {}"],
  ["between type and name", "a.c", "static void __attribute__((constructor)) setup(void) {}"],
  ["after the parameter list", "a.c", "static void setup(void) __attribute__((constructor)) {}"],
  ["on a pointer declarator", "a.c", "static int *setup(void) __attribute__((constructor)) {}"],
  ["as a leading C++ attribute", "a.cpp", "[[gnu::constructor]] static void setup() {}"],
  ["after the C++ declarator name", "a.cpp", "static void setup [[gnu::constructor]] () {}"],
  ["before a C++ class keyword", "a.cpp", "[[deprecated]] class setup {};"],
  ["after a C++ class keyword", "a.cpp", "class [[deprecated]] setup {};"],
  ["after a C struct body", "a.c", "struct setup { int x; } __attribute__((packed));"],
] as const)("excludes a declaration with an attribute %s", async (_label, file, declaration) => {
  const names = await findingNames(file, `${declaration}\nstatic int plain(void) { return 1; }\n`);
  expect(names).toEqual(["plain"]);
});
