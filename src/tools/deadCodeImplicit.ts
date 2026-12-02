import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";
import type { SupportedLanguage } from "../types/index.js";

/** Identifies an in-class C++ constructor or destructor name in its declarator. */
export function cppLifecycleName(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  if (node.type !== "function_declarator") return null;
  const name = node.childForFieldName("declarator");
  if (name?.type === "destructor_name") return name;
  if (name?.type !== "identifier") return null;
  const body = node.parent?.parent;
  if (body?.type !== "field_declaration_list") return null;
  return body.parent?.childForFieldName("name")?.text === name.text ? name : null;
}

/** Recognizes declarations invoked by syntax that does not spell their names. */
export function implicitlyInvoked(
  node: Parser.SyntaxNode,
  name: string,
  language: SupportedLanguage
): boolean {
  switch (language) {
    case "java":
      return node.type === "constructor_declaration";
    case "typescript":
      return node.type === "method_definition" && name === "constructor";
    case "ruby":
      return node.type === "method" && name === "initialize";
    case "cpp": {
      const declarator = declaredFunction(node)?.fn ?? null;
      return (
        declarator !== null &&
        (cppLifecycleName(declarator) !== null ||
          declarator.childForFieldName("declarator")?.type === "operator_name")
      );
    }
    default:
      return false;
  }
}
