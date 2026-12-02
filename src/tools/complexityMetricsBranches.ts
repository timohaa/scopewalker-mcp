import type Parser from "tree-sitter";

/** Recognizes Rust pattern bindings with an explicit failure block. */
export function isLetElse(node: Parser.SyntaxNode): boolean {
  return node.type === "let_declaration" && node.childForFieldName("alternative") !== null;
}

const expressions = new Set([
  "binary_expression",
  "binary",
  "boolean_operator",
  "augmented_assignment_expression",
  "operator_assignment",
]);
const operators = new Set(["&&", "||", "and", "or", "??", "??=", "&&=", "||="]);

/** Matches operators whose right operand is conditionally evaluated. */
export function isShortCircuit(node: Parser.SyntaxNode): boolean {
  return expressions.has(node.type) && node.children.some((child) => operators.has(child.type));
}
