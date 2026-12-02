import type Parser from "tree-sitter";
import type { SupportedLanguage } from "../types/index.js";
import {
  C_FAMILY_TRAILING_DOC,
  isCFamily,
  isCommentNode,
  isDocCommentText,
} from "./documentationCoverageLanguageUtils.js";

/**
 * Parents that wrap a declaration without separating it from a comment above it.
 * `export function f()` and `@dec class C` put the doc comment above the wrapper,
 * so the wrapper's first row is where the declaration really starts.
 */
const DECLARATION_WRAPPERS = new Set([
  "export_statement",
  "decorated_definition",
  "variable_declarator",
  "lexical_declaration",
  "variable_declaration",
  "public_field_definition",
]);

/** C/C++ records, which a typedef, member or variable declaration can carry as its type. */
const C_RECORD_SPECIFIERS = new Set([
  "class_specifier",
  "struct_specifier",
  "union_specifier",
  "enum_specifier",
]);

/**
 * C/C++ statements that start with the record they define: `typedef struct P {} P;`,
 * a nested `struct Inner {};` member, and `struct Cfg {} cfg;`.
 */
const C_RECORD_STATEMENTS = new Set(["type_definition", "field_declaration", "declaration"]);

/** Ruby definitions, which return their name so `private def a` can take it. */
const RUBY_DEFINITIONS = new Set(["method", "singleton_method"]);

/**
 * C++ parents whose leading line belongs to the declaration they wrap. The
 * `template <typename T>` line and `extern "C"` sit above the declarator, so
 * the doc comment sits above them.
 */
const C_DECLARATION_PREFIXES = new Set(["template_declaration", "linkage_specification"]);

/** Siblings that sit between a doc comment and the declaration it documents. */
const PREFIX_SIBLINGS = new Set(["decorator", "attribute_item"]);

/** Rust states documentation in an attribute as `#[doc = "..."]`. */
const RUST_DOC_ATTRIBUTE = /^#\s*\[\s*doc\s*=/;

/**
 * Last row a node occupies.
 * tree-sitter-rust ends a `line_comment` on the row after its text, so the
 * trailing newline has to come off before the row is counted.
 */
function lastRow(node: Parser.SyntaxNode): number {
  const trimmed = node.text.replace(/\s+$/, "");
  return node.startPosition.row + (trimmed.split("\n").length - 1);
}

/** True when only whitespace precedes the node on its first line. */
function startsOwnLine(node: Parser.SyntaxNode, lines: string[]): boolean {
  const line = lines[node.startPosition.row] ?? "";
  return line.slice(0, node.startPosition.column).trim() === "";
}

/**
 * True when a node may be replaced by its parent for the purpose of finding the
 * declaration's first row. A declaration that follows another one on an earlier
 * row (`const a = 1,\n  b = () => {}`) must not inherit the first one's position.
 */
function canWiden(node: Parser.SyntaxNode): boolean {
  const previous = node.previousNamedSibling;
  if (previous === null) return true;
  if (PREFIX_SIBLINGS.has(previous.type)) return true;
  return previous.startPosition.row === node.startPosition.row;
}

/** True when a C/C++ statement declares the record as its own type. */
function isRecordStatement(node: Parser.SyntaxNode, parent: Parser.SyntaxNode): boolean {
  return (
    C_RECORD_SPECIFIERS.has(node.type) &&
    C_RECORD_STATEMENTS.has(parent.type) &&
    parent.childForFieldName("type")?.id === node.id
  );
}

/**
 * True for either step of the climb from a Ruby `def` to the call that takes it
 * as its first argument on the same line (`private def a`).
 */
function isRubyModifierCall(node: Parser.SyntaxNode, parent: Parser.SyntaxNode): boolean {
  const definition = node.type === "argument_list" ? node.firstNamedChild : node;
  const call = node.type === "argument_list" ? parent : parent.parent;
  if (definition === null || !RUBY_DEFINITIONS.has(definition.type)) return false;
  return (
    call?.type === "call" &&
    call.childForFieldName("arguments")?.firstNamedChild?.id === definition.id &&
    call.startPosition.row === definition.startPosition.row
  );
}

/** True when a node's parent belongs to the same declaration as the node. */
function isWrappedBy(node: Parser.SyntaxNode, parent: Parser.SyntaxNode): boolean {
  if (isRecordStatement(node, parent) || isRubyModifierCall(node, parent)) return true;
  if (parent.type === "variable_declarator")
    return parent.childForFieldName("value")?.id === node.id;
  if (node.type === "variable_declarator") {
    return (
      parent.namedChildren.find((child) => child.type === "variable_declarator")?.id === node.id
    );
  }
  if (parent.type === "body_statement" && parent.startIndex === node.startIndex) return true;
  if (C_DECLARATION_PREFIXES.has(parent.type)) return true;
  return DECLARATION_WRAPPERS.has(parent.type) && canWiden(node);
}

/** Climbs through wrappers that share the declaration's leading row. */
function widenThroughWrappers(node: Parser.SyntaxNode): Parser.SyntaxNode {
  let current = node;
  while (current.parent !== null && isWrappedBy(current, current.parent)) {
    current = current.parent;
  }
  return current;
}

/**
 * True when a Doxygen trailing comment (`int x(); ///< ...`) follows a C/C++
 * declaration on its last line. That form documents the declaration before it.
 * After a record it documents the variable or member the statement declares,
 * except in a typedef, where the record and the declared name are one type.
 */
export function hasTrailingDoc(node: Parser.SyntaxNode, language: SupportedLanguage): boolean {
  if (!isCFamily(language)) return false;
  if (node.type.endsWith("_specifier") && node.parent?.type !== "type_definition") return false;
  const declaration = widenThroughWrappers(node);
  const next = declaration.nextSibling;
  return (
    next !== null &&
    isCommentNode(next) &&
    next.startPosition.row === declaration.endPosition.row &&
    C_FAMILY_TRAILING_DOC.test(next.text)
  );
}

/** True for a Rust `#[doc = "..."]` attribute, which documents the item it precedes. */
function isRustDocAttribute(node: Parser.SyntaxNode, language: SupportedLanguage): boolean {
  return (
    language === "rust" && node.type === "attribute_item" && RUST_DOC_ATTRIBUTE.test(node.text)
  );
}

/** Whether the sibling can belong to the declaration's leading documentation block. */
function isAdjacentPrefix(node: Parser.SyntaxNode, row: number, lines: string[]): boolean {
  if (PREFIX_SIBLINGS.has(node.type)) {
    const end = lastRow(node);
    return end === row || end === row - 1;
  }
  return isCommentNode(node) && lastRow(node) === row - 1 && startsOwnLine(node, lines);
}

/** Rust exposes doc-comment ownership directly in its grammar. */
function documentsFollowingItem(node: Parser.SyntaxNode, language: SupportedLanguage): boolean {
  if (language === "rust") {
    return isRustDocAttribute(node, language) || node.childForFieldName("outer") !== null;
  }
  return isCommentNode(node) && isDocCommentText(node.text, language);
}

/**
 * Finds the comment block immediately above a declaration.
 *
 * A comment documents a declaration only when its last line is the line directly
 * above the declaration's first line, counting decorators and attributes as part
 * of the declaration. A blank line, a trailing comment on another statement's
 * line, or another declaration in between all break the association.
 */
export function findDocAbove(
  node: Parser.SyntaxNode,
  lines: string[],
  language: SupportedLanguage
): boolean {
  const declaration = widenThroughWrappers(node);
  let row = declaration.startPosition.row;
  let sibling = declaration.previousSibling;
  while (sibling !== null && isAdjacentPrefix(sibling, row, lines)) {
    if (documentsFollowingItem(sibling, language)) return true;
    row = sibling.startPosition.row;
    sibling = sibling.previousSibling;
  }
  return false;
}
