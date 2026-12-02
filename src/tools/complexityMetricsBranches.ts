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

/**
 * Counts the operators in a node whose right operand is conditionally evaluated.
 *
 * Binary operators nest, so each node holds at most one. Rust's `let_chain`
 * (`if let Some(x) = a && let Some(y) = b`) is flat: one node holds every `&&`.
 */
export function countShortCircuits(node: Parser.SyntaxNode): number {
  if (node.type === "let_chain") return node.children.filter((child) => child.type === "&&").length;
  return expressions.has(node.type) && node.children.some((child) => operators.has(child.type))
    ? 1
    : 0;
}
