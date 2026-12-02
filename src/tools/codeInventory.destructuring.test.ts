import { expect, it } from "vitest";
import { parseCode } from "../lib/treeSitter.js";
import { extractItems } from "./codeInventoryHelpers.js";

it.each(["javascript", "typescript"] as const)(
  "extracts %s binding positions in order",
  async (language) => {
    const annotation = language === "typescript" ? ": Options" : "";
    const code = `const { host = fallback,
  [key]: [first = alt,,...tail], nested: { old: renamed }, ...rest }${annotation} = load(), f = x => x;
let {} = empty;
var [v] = values, legacy = () => 1;
const { name: label } = function named() {};`;
    const tree = await parseCode(code, language);
    expect(tree?.rootNode.hasError).toBe(false);
    const items = tree?.rootNode.namedChildren.flatMap((node) =>
      extractItems(node, language, true)
    );
    expect(items?.map(({ name, line, type }) => [name, line, type])).toEqual([
      ["host", 1, "constant"],
      ["first", 2, "constant"],
      ["tail", 2, "constant"],
      ["renamed", 2, "constant"],
      ["rest", 2, "constant"],
      ["f", 2, "function"],
      ["v", 4, "constant"],
      ["legacy", 4, "constant"],
      ["label", 5, "constant"],
    ]);
  }
);
