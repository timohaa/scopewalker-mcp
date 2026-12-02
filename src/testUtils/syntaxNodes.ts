import type Parser from "tree-sitter";
import { parseCode } from "../lib/treeSitter.js";
import type { GrammarId } from "../lib/treeSitterGrammars.js";

/** Parses code and returns its root node, failing the test when the grammar cannot load. */
export async function parseRoot(code: string, grammar: GrammarId): Promise<Parser.SyntaxNode> {
  const tree = await parseCode(code, grammar);
  if (tree === null) throw new Error(`Failed to parse ${grammar}`);
  return tree.rootNode;
}

/**
 * Parses code and returns the first node, in depth-first order, whose type is one
 * of `nodeTypes`. Fails the test when no such node exists.
 */
export async function firstNodeOfType(
  code: string,
  grammar: GrammarId,
  ...nodeTypes: string[]
): Promise<Parser.SyntaxNode> {
  /** Depth-first search for the first node of a target type. */
  function find(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
    if (nodeTypes.includes(node.type)) return node;
    for (const child of node.children) {
      const found = find(child);
      if (found !== null) return found;
    }
    return null;
  }

  const result = find(await parseRoot(code, grammar));
  if (result === null) throw new Error(`No ${nodeTypes.join("/")} in ${grammar} source`);
  return result;
}
