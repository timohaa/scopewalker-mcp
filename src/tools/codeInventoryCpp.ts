import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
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

const RECORD_TYPES = ["class_specifier", "struct_specifier", "union_specifier"];

/**
 * Reads the name of a record declared out of line or as a specialization:
 * `class Outer::Inner {}` or `class Box<int> {}`. Returns null for a plain name.
 */
export function qualifiedRecordName(node: Parser.SyntaxNode): string | null {
  if (!RECORD_TYPES.includes(node.type)) return null;
  const name = node.childForFieldName("name");
  return name && ["qualified_identifier", "template_type"].includes(name.type) ? name.text : null;
}

/** Splits a possibly qualified name into its segments, leaving out template arguments. */
function pathParts(node: Parser.SyntaxNode): string[] {
  if (node.type === "template_type") {
    const name = node.childForFieldName("name");
    return name ? pathParts(name) : [node.text];
  }
  // `namespace A::C` names two scopes.
  if (node.type === "nested_namespace_specifier") return node.namedChildren.flatMap(pathParts);
  if (node.type === "qualified_identifier") {
    return [node.childForFieldName("scope"), node.childForFieldName("name")].flatMap((part) =>
      part ? pathParts(part) : []
    );
  }
  return [node.text];
}

/** Collects enclosing namespaces and record names in qualification order. */
function enclosingScopes(node: Parser.SyntaxNode): string[] {
  const scopes: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "namespace_definition" || RECORD_TYPES.includes(parent.type)) {
      const name = parent.childForFieldName("name");
      if (name) scopes.unshift(...pathParts(name));
    }
  }
  return scopes;
}

/**
 * Collects the qualified name of every record the file defines.
 *
 * The tree is read instead of the inventory items because a record hidden as
 * private still owns its out-of-line members.
 */
function recordOwners(root: Parser.SyntaxNode): Set<string> {
  const owners = new Set<string>();
  walkNode(root, (node) => {
    if (!RECORD_TYPES.includes(node.type) || !isRecordDefinition(node)) return;
    const name = node.childForFieldName("name");
    if (name) owners.add([...enclosingScopes(node), ...pathParts(name)].join("::"));
  });
  return owners;
}

/** Removes qualified definitions when their record is present in the same file. */
export function dropOutOfLineMembers(
  items: InventoryItem[],
  nodes: Map<InventoryItem, Parser.SyntaxNode>
): InventoryItem[] {
  const [anyNode] = nodes.values();
  if (!anyNode) return items;
  const owners = recordOwners(anyNode.tree.rootNode);
  return items.filter((item) => {
    const node = nodes.get(item);
    if (!node || item.type !== "function") return true;
    const name = declaredFunction(node)?.name;
    if (name?.type !== "qualified_identifier") return true;
    const scope = pathParts(name).slice(0, -1);
    const context = enclosingScopes(node);
    while (context.length && !owners.has([...context, ...scope].join("::"))) context.pop();
    return !owners.has([...context, ...scope].join("::"));
  });
}
