import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
import { boundNames } from "../lib/boundNames.js";

type Node = Parser.SyntaxNode;
const functions =
  /^(arrow_function|method_definition|(?:generator_)?function(?:_declaration|_expression)?)$/;
const blocks = new Set([
  "class",
  "statement_block",
  "catch_clause",
  "for_statement",
  "for_in_statement",
  "switch_body",
]);
// Bodies that stop a `var` from hoisting without being functions: a class static
// block, and a TypeScript namespace or `declare module` body.
const varBoundaries = new Set(["class_static_block", "internal_module", "module"]);

/** Finds the lexical environment that owns a declaration or use. */
function scopeOf(node: Node, hoisted = false): Node {
  let parent = node.parent;
  while (parent) {
    if (
      parent.type === "program" ||
      functions.test(parent.type) ||
      varBoundaries.has(parent.type) ||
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

/** Reads the name of a class or enum, when the parser found one. */
function typeDeclarationName(node: Node): Node[] {
  // TypeScript names a class with a type_identifier, which is no binding pattern.
  const name = node.childForFieldName("name");
  return name && !name.isMissing ? [name] : [];
}

/** Reads the local names an import specifier, namespace import or import clause binds. */
function importedNames(node: Node): Node[] {
  if (node.type === "import_specifier")
    return boundNames(node.childForFieldName("alias") ?? node.childForFieldName("name"));
  if (["namespace_import", "import_clause"].includes(node.type))
    return node.namedChildren.filter((c) => c.type === "identifier");
  return [];
}

/** Reads binding positions for the lexical declaration index. */
function declaredNames(node: Node): Node[] {
  if (node.type === "variable_declarator") return boundNames(node.childForFieldName("name"));
  if (
    ["function_signature", "function_declaration", "generator_function_declaration"].includes(
      node.type
    )
  )
    return boundNames(node.childForFieldName("name"));
  if (["class_declaration", "abstract_class_declaration", "enum_declaration"].includes(node.type))
    return typeDeclarationName(node);
  if (node.type === "for_in_statement" && node.childForFieldName("kind"))
    return boundNames(node.childForFieldName("left"));
  if (node.type === "catch_clause") return boundNames(node.childForFieldName("parameter"));
  return importedNames(node);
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
  // A named function expression binds its own name inside itself; the grammar
  // calls the generator form `generator_function`, with no `_expression` suffix.
  if (/^(generator_function|function(_expression)?)$/.test(node.type) && self)
    bindings.add(self.text);
  scopes.set(node.id, bindings);
}

/** Finds the scopes that hold the names a declaring node introduces. */
function declarationScopes(node: Node): Node[] {
  if (node.type === "catch_clause") return [node];
  if (node.type === "for_in_statement") {
    // `for (var x of xs)` also binds x in the enclosing function. The loop keeps
    // its own entry so a use inside the loop still resolves to the loop.
    return node.childForFieldName("kind")?.text === "var" ? [node, scopeOf(node, true)] : [node];
  }
  return [scopeOf(node, node.parent?.type === "variable_declaration")];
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
    if (node.type === "class")
      scopes.set(node.id, new Set(typeDeclarationName(node).map((n) => n.text)));
    if (functions.test(node.type)) {
      recordParameters(node, scopes);
      if (!node.type.endsWith("declaration")) return;
    }
    const names = declaredNames(node);
    if (!names.length) return;
    for (const scope of declarationScopes(node)) {
      const bindings = scopes.get(scope.id) ?? new Set<string>();
      for (const name of names) bindings.add(name.text);
      scopes.set(scope.id, bindings);
    }
  });
  return (use, name) => resolveScope(scopes, use, name);
}
