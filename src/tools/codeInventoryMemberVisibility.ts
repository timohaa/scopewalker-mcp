import type Parser from "tree-sitter";
import type { MethodVisibility, SupportedLanguage } from "../types/index.js";

/** The three access keywords, spelled the same way in C++ and Ruby. */
const VISIBILITY_KEYWORDS: Record<string, MethodVisibility> = {
  public: "public",
  private: "private",
  protected: "protected",
};

/**
 * Ruby calls that take method definitions or symbols as arguments rather than
 * opening a section: `private def x`, `private :a, :b`.
 */
const RUBY_ARGUMENT_MARKERS: Record<string, MethodVisibility> = {
  ...VISIBILITY_KEYWORDS,
  private_class_method: "private",
  public_class_method: "public",
};

const RUBY_METHOD_TYPES = ["method", "singleton_method"];

/**
 * The visibility a member has before any marker appears in the class body.
 *
 * Only C++ makes this depend on the declaration: `class` members start private
 * and `struct` members start public, which is the one place the same body node
 * means two different things.
 */
export function defaultSectionVisibility(
  classNode: Parser.SyntaxNode,
  language: SupportedLanguage
): MethodVisibility {
  if (language === "cpp" && classNode.type === "class_specifier") return "private";
  return "public";
}

/** Reads a Ruby visibility section written as a bare keyword or an argument-free call. */
export function readSectionMarker(node: Parser.SyntaxNode): MethodVisibility | null {
  if (node.type === "identifier") return VISIBILITY_KEYWORDS[node.text] ?? null;

  const call = readVisibilityCall(node);
  if (call?.args.length === 0)
    return VISIBILITY_KEYWORDS[node.childForFieldName("method")?.text ?? ""] ?? null;
  return null;
}

/** A Ruby method defined inline as the argument of a visibility call. */
export interface InlineVisibilityMethod {
  methodNode: Parser.SyntaxNode;
  visibility: MethodVisibility;
}

/**
 * Reads Ruby's `private def x; end` form.
 *
 * The method is nested inside the call's `argument_list`, so it is not a direct
 * child of the class body and is invisible to a caller that only scans siblings.
 */
export function readInlineVisibilityCall(node: Parser.SyntaxNode): InlineVisibilityMethod[] {
  const call = readVisibilityCall(node);
  if (!call) return [];

  return call.args
    .filter((arg) => RUBY_METHOD_TYPES.includes(arg.type))
    .map((methodNode) => ({ methodNode, visibility: call.visibility }));
}

/** Method names a Ruby visibility call marks after the fact, e.g. `private :a, :b`. */
export interface RetroactiveMarks {
  names: string[];
  visibility: MethodVisibility;
}

/** Reads the method name out of a symbol or string literal, unless it is computed. */
function literalName(node: Parser.SyntaxNode): string[] {
  if (node.type === "simple_symbol") return [node.text.replace(/^:/, "")];
  if (!["string", "delimited_symbol", "bare_symbol", "bare_string"].includes(node.type)) return [];
  const [content, ...rest] = node.namedChildren;
  return content?.type === "string_content" && rest.length === 0 ? [content.text] : [];
}

/** Selects literal method-name nodes so reference counting can still visit computed array entries. */
export function markedLiterals(arg: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const elements = ["array", "symbol_array", "string_array"].includes(arg.type)
    ? arg.namedChildren
    : [arg];
  return elements.filter((element) => literalName(element).length > 0);
}

/**
 * Reads Ruby's `private :a, :b` form, which names methods already defined above
 * it. Names may also be strings or sit in an array: `private "a"`, `private %i[a b]`.
 */
export function readRetroactiveMarks(node: Parser.SyntaxNode): RetroactiveMarks | null {
  const call = readVisibilityCall(node);
  if (!call) return null;

  const names = call.args.flatMap(markedLiterals).flatMap(literalName);

  return names.length > 0 ? { names, visibility: call.visibility } : null;
}

/** Shared shape behind both Ruby argument forms: a visibility call and its arguments. */
function readVisibilityCall(
  node: Parser.SyntaxNode
): { visibility: MethodVisibility; args: Parser.SyntaxNode[] } | null {
  if (node.type !== "call") return null;

  const target = node.childForFieldName("receiver");
  if (target && target.type !== "self") return null;
  const receiver = node.childForFieldName("method");
  const visibility = receiver ? RUBY_ARGUMENT_MARKERS[receiver.text] : undefined;
  if (visibility === undefined) return null;

  const argumentList = node.children.find((child) => child.type === "argument_list");
  return { visibility, args: argumentList?.namedChildren ?? [] };
}
