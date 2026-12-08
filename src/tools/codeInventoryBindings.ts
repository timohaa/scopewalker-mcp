import type Parser from "tree-sitter";
import { boundNames } from "../lib/boundNames.js";
import type { InventoryItem, SupportedLanguage } from "../types/index.js";
import { isExported, isPrivateSymbol } from "./codeInventoryVisibility.js";

type Node = Parser.SyntaxNode;
const callable = new Set([
  "arrow_function",
  "function_expression",
  "generator_function",
  "function",
]);
/** Checks whether the initializer directly supplies a function. */
export function hasCallableValue(node: Node): boolean {
  return callable.has(node.childForFieldName("value")?.type ?? "");
}

/** Checks whether the declaration belongs to file scope. */
function fileBinding(declaration: Node): boolean {
  const blockScoped = declaration.type !== "variable_declaration";
  for (let parent = declaration.parent; parent; parent = parent.parent) {
    if (parent.type === "statement_block" && parent.parent?.type === "ambient_declaration")
      return false;
    if (parent.type === "program") return true;
    if (["export_statement", "ambient_declaration"].includes(parent.type)) continue;
    // `module` covers a TypeScript namespace (`internal_module`) and `declare module "x"`.
    if (blockScoped || /function|method|class|static_block|module/.test(parent.type)) return false;
  }
  return false;
}

/** Classifies a direct function binding in a lexical declaration. */
function bindingType(node: Node): InventoryItem["type"] {
  const lexical = node.parent?.type === "lexical_declaration";
  return lexical && node.childForFieldName("name")?.type === "identifier" && hasCallableValue(node)
    ? "function"
    : "constant";
}

/** Returns null for nodes handled by ordinary single-item extraction. */
export function bindingItems(
  node: Node,
  language: SupportedLanguage,
  includePrivate: boolean
): InventoryItem[] | null {
  /** Applies declaration visibility to each bound name at its own source line. */
  function items(names: Node[], type: InventoryItem["type"]): InventoryItem[] {
    return names
      .filter((n) => includePrivate || !isPrivateSymbol(n.text, node, language))
      .map((n) => ({
        name: n.text,
        line: n.startPosition.row + 1,
        exported: isExported(n.text, node, language),
        type,
      }));
  }
  if (language === "go" && node.type === "const_spec") {
    return node.parent?.parent?.type === "source_file"
      ? items(
          // The field also holds the commas of `const A, B = 1, 2`.
          node.childrenForFieldName("name").filter((n) => n.isNamed),
          "constant"
        )
      : [];
  }
  if (
    !["typescript", "javascript"].includes(language) ||
    !["variable_declaration", "lexical_declaration"].includes(node.type)
  )
    return null;
  if (!fileBinding(node)) return [];
  return node.namedChildren
    .filter((n) => n.type === "variable_declarator")
    .flatMap((n) => items(boundNames(n.childForFieldName("name")), bindingType(n)));
}
