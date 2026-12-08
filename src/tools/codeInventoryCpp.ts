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

/** Reads the declared record name, including qualified names and specializations. */
export function recordName(node: Parser.SyntaxNode): string | null {
  const name = node.childForFieldName("name");
  // The C++ grammar recovers an unnamed enum with a user-defined base as ERROR(:) name.
  if (!name || name.isMissing || name.previousNamedSibling?.text === ":") return null;
  return name.text || null;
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
    const scope = node.childForFieldName("scope");
    const parts = [scope, node.childForFieldName("name")].flatMap((part) =>
      part ? pathParts(part) : []
    );
    return scope ? parts : ["", ...parts];
  }
  return [node.text];
}

/** Collects enclosing namespaces and record names in qualification order. */
function enclosingScopes(node: Parser.SyntaxNode): string[] {
  const scopes: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type !== "namespace_definition" && !RECORD_TYPES.includes(parent.type)) continue;
    const name = parent.childForFieldName("name");
    if (name) scopes.unshift(...pathParts(name));
  }
  return scopes;
}

interface Scope {
  children: Map<string, Scope>;
  inline: Set<Scope>;
  record: boolean;
}

/** Looks up or creates one fully qualified scope. Reopened namespaces share the same entry. */
function enterScope(parent: Scope, name: string): Scope {
  const scope = parent.children.get(name) ?? {
    children: new Map<string, Scope>(),
    inline: new Set<Scope>(),
    record: false,
  };
  parent.children.set(name, scope);
  return scope;
}

/** Indexes record paths and the namespace edges that lookup can cross implicitly. */
function recordOwners(root: Parser.SyntaxNode): Scope {
  const tree: Scope = { children: new Map(), inline: new Set(), record: false };
  walkNode(root, (node) => {
    const inline =
      node.type === "namespace_definition" && node.children.some((c) => c.type === "inline");
    if (!inline && !(RECORD_TYPES.includes(node.type) && isRecordDefinition(node))) return;
    const name = node.childForFieldName("name");
    if (!name) return;
    const path = [...enclosingScopes(node), ...pathParts(name)];
    const last = path.pop();
    if (last === undefined) return;
    const parent = path.reduce(enterScope, tree);
    const child = enterScope(parent, last);
    if (inline) parent.inline.add(child);
    else child.record = true;
  });
  return tree;
}

/** Looks up a record without enumerating every spelling of its inline namespaces. */
function hasOwner(tree: Scope, path: string[]): boolean {
  let scopes = new Set([tree]);
  for (const part of path) {
    const next = new Set<Scope>();
    for (const scope of scopes) {
      // Set iteration also visits inline namespaces reached from an inline namespace.
      for (const child of scope.inline) scopes.add(child);
      const child = scope.children.get(part);
      if (child) next.add(child);
    }
    scopes = next;
  }
  return [...scopes].some((scope) => scope.record);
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
    if (scope[0] === "") return !hasOwner(owners, scope.slice(1));
    const context = enclosingScopes(node);
    while (context.length && !hasOwner(owners, [...context, ...scope])) context.pop();
    return !hasOwner(owners, [...context, ...scope]);
  });
}
