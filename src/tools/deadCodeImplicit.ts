import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";
import type { SupportedLanguage } from "../types/index.js";
import { declaringBody } from "./codeInventoryMembers.js";

/** Java constructor forms, which repeat the type's name without referring to it. */
export const JAVA_CONSTRUCTOR_TYPES = new Set([
  "constructor_declaration",
  "compact_constructor_declaration",
]);

/** Identifies an in-class C++ constructor or destructor name in its declarator. */
export function cppLifecycleName(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  if (node.type !== "function_declarator") return null;
  const name = node.childForFieldName("declarator");
  if (name?.type === "destructor_name") return name;
  if (name?.type !== "identifier") return null;
  // A templated member sits under one `template_declaration` per parameter list.
  let body = node.parent?.parent;
  while (body?.type === "template_declaration") body = body.parent;
  if (body?.type !== "field_declaration_list") return null;
  return body.parent?.childForFieldName("name")?.text === name.text ? name : null;
}

// The node types that implement each kind of TypeScript overload signature.
const TS_OVERLOAD_IMPLEMENTATIONS = new Map([
  ["function_signature", ["function_declaration", "generator_function_declaration"]],
  ["method_signature", ["method_definition"]],
]);

/**
 * Identifies the name of a TypeScript overload signature whose implementation
 * shares its body.
 *
 * The name repeats the implementation's declaration, so it is no reference. A
 * signature with no implementation beside it keeps its name counted, which can
 * only keep a symbol alive.
 */
export function tsOverloadName(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  const implementations = TS_OVERLOAD_IMPLEMENTATIONS.get(node.type);
  const name = node.childForFieldName("name");
  if (!implementations || !name) return null;
  const implemented = declaringBody(node)?.children.some((sibling) => {
    const declaration =
      sibling.type === "export_statement" ? sibling.childForFieldName("declaration") : sibling;
    return (
      declaration !== null &&
      implementations.includes(declaration.type) &&
      declaration.childForFieldName("name")?.text === name.text
    );
  });
  return implemented === true ? name : null;
}

/** Recognizes a C++ constructor, destructor, operator or conversion operator. */
function isCppSpecialMember(node: Parser.SyntaxNode): boolean {
  const declarator = declaredFunction(node)?.fn ?? null;
  if (declarator === null) return false;
  // Only a conversion operator (`operator bool()`) has an abstract declarator.
  return (
    declarator.type === "abstract_function_declarator" ||
    cppLifecycleName(declarator) !== null ||
    declarator.childForFieldName("declarator")?.type === "operator_name"
  );
}

/** Recognizes declarations invoked by syntax that does not spell their names. */
export function implicitlyInvoked(
  node: Parser.SyntaxNode,
  name: string,
  language: SupportedLanguage
): boolean {
  switch (language) {
    case "java":
      return JAVA_CONSTRUCTOR_TYPES.has(node.type);
    case "typescript":
      return node.type === "method_definition" && name === "constructor";
    case "ruby":
      return node.type === "method" && name === "initialize";
    case "cpp":
      return isCppSpecialMember(node);
    default:
      return false;
  }
}
