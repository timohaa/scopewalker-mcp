import type Parser from "tree-sitter";
import type { MethodVisibility } from "../types/index.js";

/** Reads the access label in force before a member in the same branch. */
function precedingAccess(member: Parser.SyntaxNode): MethodVisibility | null {
  for (let sibling = member.previousNamedSibling; sibling; sibling = sibling.previousNamedSibling) {
    if (sibling.type !== "access_specifier") continue;
    const label = sibling.text;
    if (label === "public" || label === "protected" || label === "private") return label;
  }
  return null;
}

/** Reads the nearest explicit C++ access label along this preprocessor branch. */
export function cppMemberAccess(member: Parser.SyntaxNode): MethodVisibility | null {
  let current: Parser.SyntaxNode | null = member;
  while (current.parent) {
    const parent: Parser.SyntaxNode = current.parent;
    if (
      !parent.type.startsWith("preproc_") &&
      !["template_declaration", "field_declaration_list"].includes(parent.type)
    )
      return null;
    if (!["preproc_else", "preproc_elif"].includes(current.type)) {
      const label = precedingAccess(current);
      if (label) return label;
    }
    if (parent.type === "field_declaration_list") return null;
    current = parent;
  }
  return null;
}
