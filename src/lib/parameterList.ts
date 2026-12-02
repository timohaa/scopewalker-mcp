import type Parser from "tree-sitter";
import { declaredFunction } from "./functionNames.js";

/**
 * Shared parameter-node conventions.
 *
 * Both the prop-drilling and complexity tools have to locate a function's
 * parameter list and apply the same Python receiver rules. They previously kept
 * private copies that drifted: only one learned to prefer the `parameters`
 * field and to recurse into C/C++ declarators, so prop drilling reported Go
 * receivers as parameters and saw no C/C++ parameters at all. A shared
 * implementation keeps the callers synchronized.
 */

// Parameter-list node types across grammars: TS/JS (formal_parameters),
// Python/Rust (parameters), C/C++/Go (parameter_list), Ruby (method_parameters).
export const PARAM_LIST_TYPES = [
  "formal_parameters",
  "parameters",
  "parameter_list",
  "method_parameters",
];

/**
 * Locates a function's parameter list.
 * The named field is preferred because Go's method_declaration also carries a
 * receiver parameter_list, which a positional scan would match first.
 * C/C++ expose no such field and nest the list inside the declarator instead.
 */
export function findParameterList(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  const byField = node.childForFieldName("parameters");
  if (byField !== null) return byField;

  const declarator = node.childForFieldName("declarator");
  if (declarator !== null) {
    return declaredFunction(node)?.fn.childForFieldName("parameters") ?? null;
  }
  return node.namedChildren.find((child) => PARAM_LIST_TYPES.includes(child.type)) ?? null;
}

/** Selects Python arguments after excluding separators, splats and a leading receiver. */
export function pythonArguments(children: Parser.SyntaxNode[]): Parser.SyntaxNode[] {
  return children.filter((child, index) => {
    const binding =
      child.childForFieldName("name") ??
      (child.type === "typed_parameter"
        ? child.namedChildren.find((node) => !node.isExtra)
        : child);
    if (!binding) return false;
    if (
      [
        "positional_separator",
        "keyword_separator",
        "list_splat_pattern",
        "dictionary_splat_pattern",
      ].includes(binding.type)
    )
      return false;
    return index !== 0 || binding.type !== "identifier" || !["self", "cls"].includes(binding.text);
  });
}
