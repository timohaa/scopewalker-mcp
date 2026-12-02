import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
import { boundNames } from "../lib/boundNames.js";

type Node = Parser.SyntaxNode;
const functions =
  /^(arrow_function|method_definition|(?:generator_)?function(?:_declaration|_expression)?)$/;
const blocks = new Set([
  "statement_block",
  "catch_clause",
  "for_statement",
  "for_in_statement",
  "switch_body",
  "class_static_block",
]);

/** Finds the lexical environment that owns a declaration or use. */
function scopeOf(node: Node, hoisted = false): Node {
  let parent = node.parent;
  while (parent) {
    if (
      parent.type === "program" ||
      functions.test(parent.type) ||
      (!hoisted && blocks.has(parent.type))
    )
      return parent;
    parent = parent.parent;
  }
  return node;
}

/** Checks whether an inventory declaration can be named by a module export. */
export function moduleDeclaration(node: Node): boolean {
  return scopeOf(node, node.type === "variable_declaration").type === "program";
}

/** Reads binding positions for the lexical declaration index. */
function declaredNames(node: Node): Node[] {
  if (node.type === "variable_declarator") return boundNames(node.childForFieldName("name"));
  if (
    ["function_declaration", "generator_function_declaration", "class_declaration"].includes(
      node.type
    )
  )
    return boundNames(node.childForFieldName("name"));
  if (node.type === "for_in_statement" && node.childForFieldName("kind"))
    return boundNames(node.childForFieldName("left"));
  if (node.type === "catch_clause") return boundNames(node.childForFieldName("parameter"));
  if (node.type === "import_specifier")
    return boundNames(node.childForFieldName("alias") ?? node.childForFieldName("name"));
  if (["namespace_import", "import_clause"].includes(node.type))
    return node.namedChildren.filter((c) => c.type === "identifier");
  return [];
}

/** Registers parameters and expression names inside their function. */
function recordParameters(node: Node, scopes: Map<number, Set<string>>): void {
  const params = node.childForFieldName("parameters")?.namedChildren ?? [
    node.childForFieldName("parameter"),
  ];
  const bindings = new Set(
    params.flatMap((p) => boundNames(p?.childForFieldName("pattern") ?? p)).map((n) => n.text)
  );
  const self = node.childForFieldName("name");
  if (node.type.endsWith("expression") && self) bindings.add(self.text);
  scopes.set(node.id, bindings);
}

/** Finds the scope that holds the names a declaring node introduces. */
function declarationScope(node: Node): Node {
  if (node.type === "catch_clause" || node.type === "for_in_statement") return node;
  return scopeOf(node, node.parent?.type === "variable_declaration");
}

/** Walks outward from a reference to the nearest scope that binds the name. */
function resolveScope(scopes: Map<number, Set<string>>, use: Node, name: string): Node | undefined {
  let scope = scopeOf(use);
  for (;;) {
    if (scopes.get(scope.id)?.has(name) === true) return scope;
    if (scope.type === "program") return undefined;
    scope = scopeOf(scope);
  }
}

/** Indexes lexical declarations before resolving references, including forward references. */
export function scriptResolver(root: Node): (use: Node, name: string) => Node | undefined {
  const scopes = new Map<number, Set<string>>();
  walkNode(root, (node) => {
    if (functions.test(node.type)) {
      recordParameters(node, scopes);
      if (!node.type.endsWith("declaration")) return;
    }
    const names = declaredNames(node);
    if (!names.length) return;
    const scope = declarationScope(node);
    const bindings = scopes.get(scope.id) ?? new Set<string>();
    for (const name of names) bindings.add(name.text);
    scopes.set(scope.id, bindings);
  });
  return (use, name) => resolveScope(scopes, use, name);
}
