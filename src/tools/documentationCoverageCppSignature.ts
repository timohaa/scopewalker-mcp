import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";

/** Finds the parameter binding without stripping identifiers from its type. */
function binding(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  let current = node.childForFieldName("declarator");
  while (current && current.type !== "identifier") {
    current =
      current.childForFieldName("declarator") ??
      current.namedChildren.find(
        (child) => child.type === "identifier" || child.type.endsWith("declarator")
      ) ??
      null;
  }
  return current;
}

/** Serializes type tokens, ignoring parameter bindings, comments and default arguments. */
function typeTokens(node: Parser.SyntaxNode, ignored = new Set<number>()): string[] {
  if (ignored.has(node.id) || node.type === "comment") return [];
  if (node.type.endsWith("parameter_declaration")) {
    const name = binding(node);
    if (name) ignored.add(name.id);
    const value = node.childForFieldName("default_value");
    if (value) ignored.add(value.id);
  }
  if (node.childCount === 0) return node.type === "=" ? [] : [node.text];
  return node.children.flatMap((child) => typeTokens(child, ignored));
}

/** Syntactic overload identity used only to resolve visibility. */
export function cSignature(node: Parser.SyntaxNode): string {
  const fn = declaredFunction(node)?.fn ?? null;
  const parts =
    fn?.namedChildren.filter((child) =>
      ["parameter_list", "type_qualifier", "ref_qualifier"].includes(child.type)
    ) ?? [];
  return JSON.stringify(parts.flatMap((child) => typeTokens(child)));
}
