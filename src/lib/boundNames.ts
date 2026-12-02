import type Parser from "tree-sitter";
type Node = Parser.SyntaxNode;
/** Visits binding positions only, excluding property keys and default expressions. */
export function boundNames(node: Node | null): Node[] {
  if (!node || node.isMissing) return [];
  if (["identifier", "shorthand_property_identifier_pattern"].includes(node.type)) return [node];
  if (node.type === "object_assignment_pattern" || node.type === "assignment_pattern")
    return boundNames(node.childForFieldName("left"));
  if (node.type === "pair_pattern") return boundNames(node.childForFieldName("value"));
  if (["array_pattern", "object_pattern", "rest_pattern"].includes(node.type))
    return node.namedChildren.flatMap(boundNames);
  return [];
}
