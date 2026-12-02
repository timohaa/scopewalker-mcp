import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { getToolHandler, parseContent } from "../testUtils/toolTestHarness.js";
import type { PropDrillingResult } from "../types/propDrilling.js";
import { registerPropDrillingTool } from "./propDrilling.js";

const handler = getToolHandler(registerPropDrillingTool, "get_prop_drilling");
it("attributes captured and shadowed parameters in the tool result", async ({ onTestFinished }) => {
  const testDir = await mkdtemp(join(tmpdir(), "prop-captures-"));
  onTestFinished(() => rm(testDir, { recursive: true, force: true }));
  const path = join(testDir, "captures.ts");
  await writeFile(
    path,
    `class A { constructor(@Inject token: string) { () => { send(token); send(token) } } }
    function outer(token = fallback) { return (token: string) => send(token) }`
  );
  const result = parseContent(await handler({ path, min_occurrences: 1 })) as PropDrillingResult;
  expect(
    result.threaded_parameters.map(({ name, occurrences, forwarding_evidence }) => ({
      name,
      occurrences,
      forwarding_evidence,
    }))
  ).toEqual([{ name: "token", occurrences: 3, forwarding_evidence: 2 }]);
});
