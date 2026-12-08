import type Parser from "tree-sitter";
const C_RECORD_TYPES = ["class_specifier", "struct_specifier", "union_specifier", "enum_specifier"];
/** Declarators that turn a typedef's name into a pointer to, or an array of, its type. */
const TYPEDEF_WRAPPERS = ["pointer_declarator", "array_declarator", "parenthesized_declarator"];

/**
 * Reads the alias a typedef declarator introduces for the type itself, or for a
 * pointer to it or an array of it. A function declarator makes the type a return
 * type, which names no record.
 */
function typedefAlias(declarator: Parser.SyntaxNode): string | null {
  let current: Parser.SyntaxNode | null = declarator;
  while (current !== null && TYPEDEF_WRAPPERS.includes(current.type)) {
    current =
      current.childForFieldName("declarator") ??
      (current.type === "parenthesized_declarator" ? current.firstNamedChild : null);
  }
  return current?.type === "type_identifier" ? current.text : null;
}

/**
 * Names an anonymous C/C++ record after the typedef that defines it
 * (`typedef struct { ... } Point;`). A plain declarator names the record itself
 * and wins. Without one, the first pointer or array alias is the only name the
 * record has (`typedef struct { ... } *Handle;`). A record that is the type of a
 * variable or an anonymous member has no type name and stays uncounted.
 */
export function typedefName(node: Parser.SyntaxNode): string | null {
  const parent = node.parent;
  if (parent?.type !== "type_definition" || !C_RECORD_TYPES.includes(node.type)) return null;
  if (parent.childForFieldName("type")?.id !== node.id) return null;
  const declarators = parent.childrenForFieldName("declarator");
  const plain = declarators.find((declarator) => declarator.type === "type_identifier");
  if (plain) return plain.text;
  for (const declarator of declarators) {
    const alias = typedefAlias(declarator);
    if (alias !== null) return alias;
  }
  return null;
}
