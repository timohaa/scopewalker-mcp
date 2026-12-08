import type Parser from "tree-sitter";
import { declaredFunction } from "../lib/functionNames.js";

/** Qualifiers that leave a by-value parameter's type, and so the overload, unchanged. */
const VALUE_QUALIFIERS = ["const", "volatile"];

/** Finds the parameter binding without stripping identifiers from its type. */
function binding(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  let current = node.childForFieldName("declarator");
  while (current && current.type !== "identifier") {
    // An array's size is not its name: `int [N]` binds nothing.
    const size = current.childForFieldName("size");
    current =
      current.childForFieldName("declarator") ??
      current.namedChildren.find(
        (child) =>
          child.id !== size?.id &&
          (child.type === "identifier" || child.type.endsWith("declarator"))
      ) ??
      null;
  }
  return current;
}

/** True for the lone `void` of `f(void)`, which declares no parameter. */
function isVoidParameterList(node: Parser.SyntaxNode): boolean {
  const only = node.namedChildCount === 1 ? node.firstNamedChild : null;
  return (
    node.type === "parameter_list" &&
    only?.type === "parameter_declaration" &&
    only.childCount === 1 &&
    only.firstChild?.type === "primitive_type" &&
    only.text === "void"
  );
}

/**
 * Finds the pointer declarator that binds the parameter itself: the one wrapping
 * the name directly, or nothing in an unnamed parameter. In `int *const *p` that
 * is the second `*`, so the `const` on the first stays part of the type.
 */
function ownPointer(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  let current = node.childForFieldName("declarator");
  while (current !== null) {
    const inner =
      current.childForFieldName("declarator") ??
      (current.type.endsWith("parenthesized_declarator") ? current.firstNamedChild : null);
    const bindsParameter = inner === null || inner.type === "identifier";
    if (current.type.endsWith("pointer_declarator") && bindsParameter) return current;
    current = inner;
  }
  return null;
}

/** Qualifiers on the parameter's own pointer (`int *const p`), which C++ ignores like by-value ones. */
function ownPointerQualifiers(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const pointer = ownPointer(node);
  if (pointer === null) return [];
  return pointer.children.filter(
    (child) => child.type === "type_qualifier" && VALUE_QUALIFIERS.includes(child.text)
  );
}

/**
 * Serializes one parameter's type with its qualifiers in a fixed place, after the
 * type they qualify, so `const int &` and `int const &` match. A parameter passed
 * by value drops `const` and `volatile`, which C++ ignores when matching overloads.
 * A pointer parameter drops them from the pointer and keeps them on the pointee.
 */
function parameterTokens(node: Parser.SyntaxNode, ignored: Set<number>): string[] {
  for (const qualifier of ownPointerQualifiers(node)) ignored.add(qualifier.id);
  const declarator = node.childForFieldName("declarator");
  const byValue = declarator === null || declarator.type === "identifier";
  const qualifiers = node.children.filter((child) => child.type === "type_qualifier");
  const kept = byValue ? qualifiers.filter((q) => !VALUE_QUALIFIERS.includes(q.text)) : qualifiers;
  const specifiers = node.children.filter(
    (child) => child.type !== "type_qualifier" && child.id !== declarator?.id
  );
  return [
    ...specifiers.flatMap((child) => typeTokens(child, ignored)),
    ...kept.map((qualifier) => qualifier.text).sort(),
    ...(declarator ? typeTokens(declarator, ignored) : []),
  ];
}

/** Serializes type tokens, ignoring parameter bindings, comments and default arguments. */
function typeTokens(node: Parser.SyntaxNode, ignored = new Set<number>()): string[] {
  if (ignored.has(node.id) || node.type === "comment") return [];
  if (isVoidParameterList(node)) return ["(", ")"];
  if (node.type.endsWith("parameter_declaration")) {
    const name = binding(node);
    if (name) ignored.add(name.id);
    const value = node.childForFieldName("default_value");
    if (value) ignored.add(value.id);
    return parameterTokens(node, ignored);
  }
  if (node.childCount === 0) return node.type === "=" ? [] : [node.text];
  return node.children.flatMap((child) => typeTokens(child, ignored));
}

/** Identifies a C++ overload when resolving access and pairing a declaration with its definition. */
export function cSignature(
  node: Parser.SyntaxNode,
  fn = declaredFunction(node)?.fn ?? null
): string {
  const parts =
    fn?.namedChildren.filter((child) =>
      ["parameter_list", "type_qualifier", "ref_qualifier"].includes(child.type)
    ) ?? [];
  return JSON.stringify(parts.flatMap((child) => typeTokens(child)));
}

/**
 * Identifies one function among those that share a name and parameter types:
 * the parameter types, plus the text around the name and parameter list with
 * whitespace removed. That text holds the template parameters and return type,
 * which alone separate `enable_if` overloads. A function declared twice has the
 * same text both times. C functions get their parameter types here too, so C++
 * overloads in a header parsed as C stay apart.
 */
export function cFunctionVariant(
  node: Parser.SyntaxNode,
  fn = declaredFunction(node)?.fn ?? null
): string {
  const parameters = fn?.childForFieldName("parameters") ?? null;
  if (fn === null || parameters === null) return "";
  let outer = node;
  while (outer.parent?.type === "template_declaration") outer = outer.parent;
  const declarators = node.childrenForFieldName("declarator");
  const first = declarators[0];
  const own = declarators.find(
    (part) => part.startIndex <= fn.startIndex && part.endIndex >= fn.endIndex
  );
  const prefixEnd = first?.startIndex ?? fn.startIndex;
  const before =
    outer.text.slice(0, prefixEnd - outer.startIndex) +
    outer.text.slice(
      (own?.startIndex ?? prefixEnd) - outer.startIndex,
      fn.startIndex - outer.startIndex
    );
  const after = fn.text.slice(parameters.endIndex - fn.startIndex);
  return `${cSignature(node, fn)}${before} ${after}`.replace(/\s+/g, "");
}
