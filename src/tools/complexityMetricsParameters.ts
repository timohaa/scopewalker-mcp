import type Parser from "tree-sitter";
import { findParameterList, pythonArguments } from "../lib/parameterList.js";
import { getFunctionNodeTypes } from "../lib/treeSitter.js";
import type { SupportedLanguage } from "../types/index.js";

/** Returns a parameter count, or null for node types outside the supported function list. */
export function countParameters(
  node: Parser.SyntaxNode,
  language: SupportedLanguage
): number | null {
  if (!node.isNamed || !getFunctionNodeTypes(language).includes(node.type)) return null;
  const paramsNode = findParameterList(node);
  if (paramsNode !== null) {
    return countActualParameters(paramsNode, language);
  }

  // Unparenthesized single-parameter arrow (`x => ...`): the parameter is a
  // bare identifier child instead of a formal_parameters node.
  if (node.type === "arrow_function" && node.childForFieldName("parameter") !== null) {
    return 1;
  }

  return 0;
}

/**
 * Counts Go parameters, expanding grouped declarations.
 * Go collapses same-typed parameters into one node (`a, b, c int`), so the
 * declaration count understates arity; unnamed parameters (`func(int)`) carry
 * no identifier and count as one each.
 */
function countGoParameters(children: Parser.SyntaxNode[]): number {
  let count = 0;

  for (const child of children) {
    if (child.type !== "parameter_declaration") {
      count++;
      continue;
    }
    const names = child.namedChildren.filter((c) => c.type === "identifier").length;
    count += Math.max(1, names);
  }

  return count;
}

/**
 * Counts actual parameters, excluding language-specific non-parameter nodes.
 *
 * Rust's shorthand receiver is one node type whatever its form (`self`, `mut self`,
 * `&self`, `&mut self`). A typed receiver (`self: Box<Self>`) is an ordinary
 * `parameter` whose pattern is the `self` keyword node. Dropping both matches the
 * Python and Go receiver rules and makes the same five-parameter method report 5
 * in all three languages.
 */
function countActualParameters(paramsNode: Parser.SyntaxNode, language: SupportedLanguage): number {
  const children = paramsNode.namedChildren.filter((child) => !child.isExtra);

  if (language === "go") return countGoParameters(children);
  if (language === "python") return pythonArguments(children).length;
  if (language === "rust")
    return children.filter(
      (c) => c.type !== "self_parameter" && c.childForFieldName("pattern")?.type !== "self"
    ).length;

  if (language === "ruby") return children.filter((c) => c.type !== "hash_splat_nil").length;
  if (language === "java")
    return children.filter((child) => child.type !== "receiver_parameter").length;
  if (language === "typescript")
    return children.filter((child) => child.childForFieldName("pattern")?.type !== "this").length;
  if (language === "c" || language === "cpp") return countCParameters(children);
  return children.length;
}

/** A sole unnamed void declares an empty parameter list in C and C++. */
function countCParameters(children: Parser.SyntaxNode[]): number {
  const only = children.length === 1 ? children[0] : undefined;
  if (only?.childForFieldName("type")?.text === "void" && !only.childForFieldName("declarator"))
    return 0;
  return children.length;
}
