import type Parser from "tree-sitter";
import type { SupportedLanguage } from "../types/index.js";

/** Languages that use JSDoc-style comment syntax. */
export const JSDOC_LANGUAGES: SupportedLanguage[] = ["typescript", "javascript", "java"];

/** Checks if a node is a comment type in tree-sitter. */
export function isCommentNode(node: Parser.SyntaxNode): boolean {
  return node.type === "comment" || node.type === "line_comment" || node.type === "block_comment";
}

/**
 * Checks if a Python function/class has a docstring as the first statement in its body.
 * Python docstrings are string literals that appear as the first statement in a function,
 * class, or module body.
 */
export function hasPythonDocstring(node: Parser.SyntaxNode): boolean {
  const block = node.children.find((child) => child.type === "block");
  if (!block) return false;

  const firstStatement = block.namedChildren.find((child) => !isCommentNode(child));
  if (firstStatement?.type !== "expression_statement") {
    return false;
  }

  let value = firstStatement.firstNamedChild;
  while (value?.type === "parenthesized_expression") {
    value = value.namedChildren.find((child) => !isCommentNode(child)) ?? null;
  }
  if (!value) return false;
  const literals =
    value.type === "concatenated_string"
      ? value.namedChildren.filter((child) => !isCommentNode(child))
      : [value];
  return literals.every((child) => child.type === "string" && !/^[a-z]*[bft]/i.test(child.text));
}

/**
 * Checks if Rust comment text documents the item that follows it.
 * `//!` and `/*!` are inner doc comments: they document the module or crate
 * they sit inside, never the next item.
 */
function isRustDocComment(text: string): boolean {
  return /^\/\/\/(?!\/)|^\/\*\*(?![*/])/.test(text);
}

/** True for C and C++, which share Doxygen comments and declarator syntax. */
export function isCFamily(language: SupportedLanguage): boolean {
  return language === "c" || language === "cpp";
}

/** Doxygen openers that document the declaration below them. */
const C_FAMILY_DOC_OPENERS = ["/**", "/*!", "///", "//!"];

/**
 * Doxygen forms that document the member before them (`int x; ///< ...`).
 * They must never be credited to the declaration that follows.
 */
export const C_FAMILY_TRAILING_DOC = /^(?:\/\/[/!]|\/\*[*!])</;

/**
 * Checks if C/C++ comment text documents the declaration that follows it.
 * Doxygen accepts `///` and `//!` as well as the two block openers; a `////`
 * banner line and the trailing `<` forms do not count.
 */
function isCFamilyDocComment(text: string): boolean {
  if (text.startsWith("////") || C_FAMILY_TRAILING_DOC.test(text)) return false;
  return C_FAMILY_DOC_OPENERS.some((opener) => text.startsWith(opener));
}

/** Classifies a complete comment using the language's documentation syntax. */
export function isDocCommentText(text: string, language: SupportedLanguage): boolean {
  if (text === "/**/") return false;
  if (isCFamily(language)) return isCFamilyDocComment(text);
  if (language === "rust") return isRustDocComment(text);
  if (language === "go") return text.startsWith("//") || text.startsWith("/*");
  if (language === "ruby") return text.startsWith("#");
  return JSDOC_LANGUAGES.includes(language) && text.startsWith("/**");
}
