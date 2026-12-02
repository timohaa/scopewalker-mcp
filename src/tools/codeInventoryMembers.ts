import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";
import type { InventoryItem, SupportedLanguage } from "../types/index.js";
import { hasCallableValue } from "./codeInventoryBindings.js";

const METHOD_TYPES = [
  "method_definition",
  "method_declaration",
  "function_definition",
  "public_method_definition",
  "method",
  "singleton_method",
  // A Java constructor is a member function under a node type of its own.
  "constructor_declaration",
  // A Java record's `Point { ... }` constructor omits the parameter list.
  "compact_constructor_declaration",
  // TypeScript spells a body-less member of an abstract class this way.
  "abstract_method_signature",
  // A member of a TypeScript `declare class`, or an overload signature.
  "method_signature",
  // Rust trait members: a required signature and a provided default method.
  "function_signature_item",
  "function_item",
];

// C/C++ members declared without a body share a node type with data fields, and
// constructors and destructors take `declaration` because they have no return type.
const DECLARATION_TYPES = ["field_declaration", "declaration"];

// Values that make a TS/JS class field a method: `handleClick = (e) => {}`.
/** Checks whether a TS/JS class field binds a function rather than a value. */
export function isFieldMethod(node: Parser.SyntaxNode): boolean {
  return (
    ["public_field_definition", "field_definition"].includes(node.type) && hasCallableValue(node)
  );
}

/** Checks if an AST node represents a method definition. */
export function isMethodNode(node: Parser.SyntaxNode): boolean {
  if (METHOD_TYPES.includes(node.type)) return true;
  if (isFieldMethod(node)) return true;

  return DECLARATION_TYPES.includes(node.type) && declaredFunction(node) !== null;
}

// Ruby names operators and setters with node types of their own, and TS gives
// `#private` fields one too.
const METHOD_NAME_TYPES = [
  "identifier",
  "property_identifier",
  "field_identifier",
  "private_property_identifier",
  "operator",
  "setter",
];

/** Extracts the method name from a method definition node. */
export function extractMethodName(node: Parser.SyntaxNode): string | null {
  const named = node.childForFieldName("name") ?? node.childForFieldName("property");
  if (named) return named.text;
  if (node.childForFieldName("declarator")) return declaredFunction(node)?.text ?? null;
  for (const child of node.children) {
    if (METHOD_NAME_TYPES.includes(child.type)) {
      return child.text;
    }
  }
  return null;
}

/** Unwraps a Python `decorated_definition` to the `def` or `class` it decorates. */
function unwrapDecorated(node: Parser.SyntaxNode): Parser.SyntaxNode {
  if (node.type !== "decorated_definition") return node;

  const definition = node.children.find(
    (child) => child.type === "function_definition" || child.type === "class_definition"
  );
  return definition ?? node;
}

/**
 * Lists the member nodes of a class body.
 *
 * Two grammars put a member somewhere other than directly under the body: Ruby
 * allows a `def` inside a conditional, and Python wraps a decorated `def` in a
 * `decorated_definition`.
 */
export function bodyMembers(
  body: Parser.SyntaxNode,
  language: SupportedLanguage
): Parser.SyntaxNode[] {
  if (language === "cpp") return body.namedChildren.map(unwrapTemplate);
  if (language === "python") return body.children.map(unwrapDecorated);
  if (language === "typescript") return withoutOverloads(body.children);

  return [...body.children];
}

/**
 * Keeps one member per overloaded TypeScript method.
 *
 * A signature is dropped when a later signature or the implementation declares
 * the same name, so `m(a: string): void; m(a: number): void; m(a) {}` lists `m`
 * once, at its implementation.
 */
function withoutOverloads(members: Parser.SyntaxNode[]): Parser.SyntaxNode[] {
  const lastDeclaration = new Map<string, number>();
  members.forEach((member, index) => {
    if (!["method_signature", "method_definition"].includes(member.type)) return;
    const name = extractMethodName(member);
    if (name !== null) lastDeclaration.set(name, index);
  });
  return members.filter((member, index) => {
    if (member.type !== "method_signature") return true;
    const name = extractMethodName(member);
    return name === null || lastDeclaration.get(name) === index;
  });
}

const FUNCTION_DECLARATION_TYPES = [
  "function_signature",
  "function_declaration",
  "generator_function_declaration",
];

/** Finds the body a TypeScript function is declared in, beneath `export` and `declare`. */
export function declaringBody(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  let body = node.parent;
  while (body && ["ambient_declaration", "export_statement"].includes(body.type)) {
    body = body.parent;
  }
  return body;
}

/**
 * Keeps one item per overloaded TypeScript function.
 *
 * A signature is dropped when a later signature or the implementation declares
 * the same name in the same body, so an overloaded function is listed once at
 * its implementation and an overloaded `declare function` once at its last
 * signature.
 */
export function dropOverloadSignatures(
  items: InventoryItem[],
  nodes: Map<InventoryItem, Parser.SyntaxNode>
): InventoryItem[] {
  const lastDeclaration = new Map<string, InventoryItem>();
  const keys = new Map<InventoryItem, string>();
  for (const item of items) {
    const node = nodes.get(item);
    if (!node || !FUNCTION_DECLARATION_TYPES.includes(node.type)) continue;
    const key = `${String(declaringBody(node)?.id)}:${item.name}`;
    keys.set(item, key);
    lastDeclaration.set(key, item);
  }
  return items.filter((item) => {
    if (nodes.get(item)?.type !== "function_signature") return true;
    return lastDeclaration.get(keys.get(item) ?? "") === item;
  });
}

/** Reads the member declaration beneath C++ template parameter lists. */
function unwrapTemplate(node: Parser.SyntaxNode): Parser.SyntaxNode {
  while (node.type === "template_declaration" && node.lastNamedChild) node = node.lastNamedChild;
  return node;
}
