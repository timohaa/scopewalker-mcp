import { describe, expect, it } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import { cSignature } from "./documentationCoverageCppSignature.js";

/** Reads the overload signature of a real parsed member declaration. */
async function signature(member: string): Promise<string> {
  const tree = await parseCode(`struct W { void render(${member}; };`, "cpp");
  const field = tree?.rootNode.descendantsOfType("field_declaration")[0];
  if (!field || tree.rootNode.hasError) throw new Error("Invalid member fixture");
  return cSignature(field);
}

describe("C++ visibility signature matching", () => {
  it("ignores parameter bindings, comments and default arguments", async () => {
    expect(await signature("const int * /* units */ value = nullptr) const &")).toBe(
      await signature("const int *) const &")
    );
  });

  it.each(["int &) const &", "double *) const &", "int *) &", "int *) const &&"])(
    "distinguishes the overload with %s",
    async (other) => {
      expect(await signature(other)).not.toBe(await signature("int *) const &"));
    }
  );
});

it("matches a factory by its own parameters", async () => {
  const tree = await parseCode("int (*factory(double))(int);", "cpp");
  const declaration = tree?.rootNode.firstNamedChild;
  if (!declaration || tree.rootNode.hasError) throw new Error("Invalid factory declaration");
  expect(cSignature(declaration)).toBe(await signature("double)"));
});
