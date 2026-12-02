import type Parser from "tree-sitter";

// Maximum recursion depth before AST traversal stops to avoid a stack overflow.
export const MAX_WALK_DEPTH = 500;

/** Recursively traverses AST nodes, invoking callback on each. */
export function walkNode(
  node: Parser.SyntaxNode,
  callback: (node: Parser.SyntaxNode) => void,
  depth = 0
): void {
  if (depth > MAX_WALK_DEPTH) {
    return;
  }
  callback(node);
  for (const child of node.children) {
    walkNode(child, callback, depth + 1);
  }
}

/** Visits a subtree in source order. Returning false skips the current node's children.
 * The exit callback runs once per visited node after its children.
 */
export function walkSubtree(
  root: Parser.SyntaxNode,
  enter: (node: Parser.SyntaxNode) => boolean,
  exit?: () => void
): void {
  const cursor = root.walk();
  for (;;) {
    if (enter(cursor.currentNode) && cursor.gotoFirstChild()) continue;
    exit?.();
    while (!cursor.gotoNextSibling()) {
      if (!cursor.gotoParent()) return;
      exit?.();
    }
  }
}
