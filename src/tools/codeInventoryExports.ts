import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
import type { SupportedLanguage } from "../types/index.js";
import { scriptResolver } from "./codeInventoryScriptScope.js";

/** Collects the local names an `export { a, b as c }` clause puts on the API surface. */
function readExportClause(clause: Parser.SyntaxNode, names: Set<string>): void {
  for (const specifier of clause.namedChildren) {
    if (specifier.type !== "export_specifier") continue;

    // The `name` field holds the local binding; an alias renames it for importers.
    const local = specifier.childForFieldName("name");
    if (local) names.add(local.text);
  }
}

/** Collects the name `export default X` exports, where X refers to a declaration above. */
function readDefaultExport(statement: Parser.SyntaxNode, names: Set<string>): void {
  if (!statement.children.some((child) => child.type === "default" || child.type === "=")) return;

  const identifier = statement.children.find((child) => child.type === "identifier");
  if (identifier) names.add(identifier.text);
}

/** Reads an `export` statement in either of its indirect forms. */
function readExportStatement(statement: Parser.SyntaxNode, names: Set<string>): void {
  if (statement.childForFieldName("source")) return;
  const clause = statement.children.find((child) => child.type === "export_clause");
  if (clause) {
    readExportClause(clause, names);
    return;
  }

  readDefaultExport(statement, names);
}

/** Collects the names an object literal lists, as in `module.exports = { A, B }`. */
function readExportedObject(value: Parser.SyntaxNode, names: Set<string>): void {
  for (const property of value.namedChildren) {
    const binding = property.childForFieldName("value");
    if (property.type === "pair" && binding?.type === "identifier") names.add(binding.text);
    if (property.type === "shorthand_property_identifier") names.add(property.text);
  }
}

/** Recognizes a direct assignment to the module exports object. */
function isModuleExports(n: Parser.SyntaxNode | null): boolean {
  return (
    n?.type === "member_expression" &&
    n.childForFieldName("object")?.text === "module" &&
    n.childForFieldName("property")?.text === "exports"
  );
}
/** Identifies the CommonJS receiver from its assignment target. */
export function exportReceiver(node: Parser.SyntaxNode): string | undefined {
  const target = node.childForFieldName("left");
  if (target?.type !== "member_expression") return;
  const object = target.childForFieldName("object");
  if (object?.text !== "exports" && !isModuleExports(target) && !isModuleExports(object)) return;

  return object?.text === "exports" ? "exports" : "module";
}
/** Reads the CommonJS `module.exports = { X }` and `exports.X = X` forms. */
function readCommonJsExport(
  node: Parser.SyntaxNode,
  names: Set<string>,
  resolve: ReturnType<typeof scriptResolver>
): void {
  const receiver = exportReceiver(node);
  if (receiver === undefined || resolve(node, receiver)) return;
  const value = node.childForFieldName("right");
  if (!value) return;

  const bindings = new Set<string>();
  if (value.type === "identifier") bindings.add(value.text);
  if (value.type === "object") readExportedObject(value, bindings);
  for (const name of bindings) if (resolve(value, name)?.type === "program") names.add(name);
}

/**
 * Collects TS/JS names exported apart from their declaration.
 *
 * A declaration marked `export` in place is recognized at the declaration site.
 * These forms name a symbol declared elsewhere in the file, so they can only be
 * resolved once the whole file has been read.
 */
export function collectExportedNames(
  rootNode: Parser.SyntaxNode,
  language: SupportedLanguage
): Set<string> {
  const names = new Set<string>();
  if (language !== "typescript" && language !== "javascript") return names;

  const resolve = scriptResolver(rootNode);
  walkNode(rootNode, (node) => {
    if (node.type === "export_statement" && node.parent?.type === "program")
      readExportStatement(node, names);
    if (node.type === "assignment_expression") readCommonJsExport(node, names, resolve);
  });
  return names;
}
