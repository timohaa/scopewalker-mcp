import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";
import type { InventoryItem } from "../types/index.js";

// The member list each record node carries when it declares a type rather than
// merely naming one.
const RECORD_BODY_TYPES: Partial<Record<string, string>> = {
  struct_specifier: "field_declaration_list",
  union_specifier: "field_declaration_list",
  class_specifier: "field_declaration_list",
  enum_specifier: "enumerator_list",
};

/**
 * Checks that a C/C++ record node declares a type instead of referring to one.
 *
 * `struct Point *p`, a `struct Point` parameter and a `struct Point start;`
 * field all parse to the same node type as the declaration itself, so the
 * member list is the only thing that separates a declaration from a mention.
 * Node types that are not records pass unconditionally.
 */
export function isRecordDefinition(node: Parser.SyntaxNode): boolean {
  const bodyType = RECORD_BODY_TYPES[node.type];
  if (bodyType === undefined) return true;

  return node.children.some((child) => child.type === bodyType);
}

/** Collects enclosing namespaces and record names in qualification order. */
function enclosingScopes(node: Parser.SyntaxNode): string[] {
  const scopes: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      ["namespace_definition", "class_specifier", "struct_specifier", "union_specifier"].includes(
        parent.type
      )
    ) {
      const name = parent.childForFieldName("name");
      if (name) scopes.unshift(name.text);
    }
  }
  return scopes;
}

/** Reads qualified owners without descending into template arguments. */
function qualifiers(node: Parser.SyntaxNode): string[] {
  const parts: string[] = [];
  let part: Parser.SyntaxNode | null = node;
  while (part?.type === "qualified_identifier") {
    const scope = part.childForFieldName("scope");
    if (scope)
      parts.push(
        scope.type === "template_type"
          ? (scope.childForFieldName("name")?.text ?? scope.text)
          : scope.text
      );
    part = part.childForFieldName("name");
  }
  return parts;
}

/** Removes qualified definitions when their record is present in the same file. */
export function dropOutOfLineMembers(
  items: InventoryItem[],
  nodes: Map<InventoryItem, Parser.SyntaxNode>
): InventoryItem[] {
  const owners = new Set<string>();
  for (const [item, node] of nodes)
    if (item.type === "class") owners.add([...enclosingScopes(node), item.name].join("::"));
  return items.filter((item) => {
    const node = nodes.get(item);
    if (!node || item.type !== "function") return true;
    const name = declaredFunction(node)?.name;
    if (name?.type !== "qualified_identifier") return true;
    const scope = qualifiers(name);
    const context = enclosingScopes(node);
    while (context.length && !owners.has([...context, ...scope].join("::"))) context.pop();
    return !owners.has([...context, ...scope].join("::"));
  });
}
