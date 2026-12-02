import { rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { DeadCodeItem, DeadCodeResult } from "../types/index.js";
import { registerDeadCodeTool } from "./deadCode.js";

const handler = getToolHandler(registerDeadCodeTool, "find_dead_code");

/** Runs the tool over a directory and returns both lists concatenated. */
async function findingsOf(path: string): Promise<DeadCodeItem[]> {
  const response = await handler({ path, limit: 100 });
  const result = parseContent(response) as DeadCodeResult;
  return [...result.dead_code, ...result.unreferenced_exports];
}

describe("find_dead_code - Java", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "scopewalker-dead-java-"));

    await writeFile(
      join(dir, "Acct.java"),
      `class PackagePrivateClass {}

interface Api { class InterfaceMember {} }
public class Holder {
  class ClassMember {}
  private void secretUnused() {}

  @Test
  void annotatedUnused() {}

  Object readResolve() {
    return this;
  }
}
`
    );
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("marks a private method as dead_code only on a directory scan", async () => {
    const dirResponse = await handler({ path: dir, limit: 100 });
    const dirResult = parseContent(dirResponse) as DeadCodeResult;
    expect(dirResult.dead_code).toContainEqual(
      expect.objectContaining({ name: "secretUnused", type: "method" })
    );

    const fileResponse = await handler({ path: join(dir, "Acct.java"), limit: 100 });
    const fileResult = parseContent(fileResponse) as DeadCodeResult;
    expect(fileResult.dead_code.some((item) => item.name === "secretUnused")).toBe(false);
    expect(fileResult.unreferenced_exports.some((item) => item.name === "secretUnused")).toBe(true);
  });

  it("marks a package-private top-level class as dead_code when scanning its directory", async () => {
    const response = await handler({ path: dir, limit: 100 });
    const result = parseContent(response) as DeadCodeResult;
    expect(result.dead_code.map((item) => item.name)).toEqual(
      expect.arrayContaining(["PackagePrivateClass", "ClassMember"])
    );
    expect(result.unreferenced_exports.map((item) => item.name)).toContain("InterfaceMember");
  });

  it("excludes an annotated method regardless of use", async () => {
    const findings = await findingsOf(dir);
    expect(findings.some((item) => item.name === "annotatedUnused")).toBe(false);
  });

  it("excludes readResolve as a serialization hook", async () => {
    const findings = await findingsOf(dir);
    expect(findings.some((item) => item.name === "readResolve")).toBe(false);
  });
});
