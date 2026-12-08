import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
import { cppMemberAccess } from "../lib/cppMemberAccess.js";
export { walkNode };
import { declaredFunction } from "../lib/functionNames.js";
import type {
  CodeInventoryResult,
  FileInventory,
  InventoryItem,
  MethodInfo,
  MethodVisibility,
  SupportedLanguage,
} from "../types/index.js";
import { bindingItems } from "./codeInventoryBindings.js";
import { recordName } from "./codeInventoryCpp.js";
import { getItemType } from "./codeInventoryItemTypes.js";
export { getItemType };
import {
  methodNames,
  bodyMembers,
  extractMethodName,
  isMethodNode,
} from "./codeInventoryMembers.js";
export { extractMethodName, isMethodNode };
import { defaultSectionVisibility } from "./codeInventoryMemberVisibility.js";
import { rubyMembers, rubyFunction } from "./codeInventoryRuby.js";
import { getJavaAccessModifier, isExported, isPrivateSymbol } from "./codeInventoryVisibility.js";
export { isExported, isPrivateSymbol };

/** Extracts inventory items from an AST node if it represents classes, functions, or bindings. */
export function extractItems(
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  includePrivate: boolean
): InventoryItem[] {
  if (language === "ruby" && ["method", "singleton_method"].includes(node.type)) {
    return rubyFunctionItems(node, includePrivate);
  }
  const bindings = bindingItems(node, language, includePrivate);
  if (bindings) return bindings;
  if (
    language === "go" &&
    ["type_alias", "type_spec"].includes(node.type) &&
    node.parent?.parent?.type !== "source_file"
  )
    return [];
  const item = extractItem(node, language, includePrivate);
  return item ? [item] : [];
}

/** Exposes a file-level Ruby method as an inventory function. */
function rubyFunctionItems(node: Parser.SyntaxNode, includePrivate: boolean): InventoryItem[] {
  const method = rubyFunction(node);
  if (!method || (!includePrivate && method.visibility === "private")) return [];
  return [{ name: method.name, type: "function", line: method.line, exported: false }];
}

/** Reads a single named declaration and its class members. */
function extractItem(
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  includePrivate: boolean
): InventoryItem | null {
  const type = getItemType(node);
  if (type === null) return null;
  // In TS/JS a `class` node is a class expression, whose name is bound only
  // inside its own body. Ruby uses the same node type for a class declaration.
  if (node.type === "class" && language !== "ruby") return null;

  const name = extractName(node);
  if (name === null) return null;

  const isPrivate = isPrivateSymbol(name, node, language);
  if (isPrivate && !includePrivate) return null;

  const exported = isExported(name, node, language);
  const line = node.startPosition.row + 1;

  const item: InventoryItem = {
    name,
    type,
    line,
    exported,
  };

  // A Rust trait is the one interface whose members the grammar nests in a body.
  if (type === "class" || type === "interface") {
    const methods = extractMethodEntries(node, language, includePrivate).map(
      ({ method }) => method
    );
    if (methods.length > 0) {
      item.methods = methods;
    }
  }

  return item;
}

// "constant" covers Ruby class/module names, which use a distinct node type from
// other languages; "scope_resolution" covers its compact form, `class A::B::E`.
// "operator" and "setter" name a Ruby `def ==` and a `def name=`.
const IDENTIFIER_TYPES = [
  "identifier",
  "type_identifier",
  "property_identifier",
  "constant",
  "scope_resolution",
  "operator",
  "setter",
];

/** Checks if a node is one of the identifier types that can hold a symbol name. */
function isIdentifierNode(node: Parser.SyntaxNode): boolean {
  return IDENTIFIER_TYPES.includes(node.type);
}

/** Extracts the identifier name from a variable_declarator node. */
function extractIdentifierFromDeclarator(declarator: Parser.SyntaxNode): string | null {
  const identifier = declarator.childForFieldName("name");
  return identifier?.type === "identifier" ? identifier.text : null;
}

/** Extracts the name identifier from a declaration node. */
export function extractName(node: Parser.SyntaxNode): string | null {
  // Arrow functions are anonymous: an identifier child is an unparenthesized
  // parameter (`x => ...`) or expression body, never the function's name.
  // Named arrows are inventoried via their enclosing lexical_declaration.
  if (node.type === "arrow_function") {
    return null;
  }

  // Checked ahead of the identifier scan because a class-typed return value
  // (`Point make()`) puts a type_identifier before the declarator.
  const declarator = declaredFunction(node);
  if (declarator) {
    return declarator.text;
  }

  if (
    ["class_specifier", "struct_specifier", "union_specifier", "enum_specifier"].includes(node.type)
  )
    return recordName(node);

  for (const child of node.children) {
    if (!child.isMissing && child.text && isIdentifierNode(child)) {
      return child.text;
    }
    if (child.type === "variable_declarator") {
      return extractIdentifierFromDeclarator(child);
    }
  }
  return null;
}

// Node types that hold a class's direct member list, per language grammar
// (TS/JS/Java: class_body, Python: block, Ruby: body_statement,
// C/C++/Rust: field_declaration_list, Rust trait: declaration_list).
const CLASS_BODY_TYPES = [
  "class_body",
  "block",
  "body_statement",
  "field_declaration_list",
  "declaration_list",
];

/** Adds a named method to the inventory with its effective visibility. */
function recordMethod(
  methods: { method: MethodInfo; node: Parser.SyntaxNode }[],
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  visibility: MethodVisibility
): void {
  for (const name of methodNames(node)) {
    methods.push({
      node,
      method: {
        name,
        line: node.startPosition.row + 1,
        // Inventory applies its naming conventions even when the member has an access label.
        visibility: isPrivateSymbol(name, node, language) ? "private" : visibility,
      },
    });
  }
}

/** Extracts methods in the class scope paired with their declaration nodes. */
export function extractMethodEntries(
  classNode: Parser.SyntaxNode,
  language: SupportedLanguage,
  includePrivate: boolean
): { method: MethodInfo; node: Parser.SyntaxNode }[] {
  const body = classNode.children.find((child) => CLASS_BODY_TYPES.includes(child.type));
  if (!body) return [];

  const methods: { method: MethodInfo; node: Parser.SyntaxNode }[] = [];
  if (language === "ruby") {
    return rubyMembers(body).filter(
      ({ method }) => includePrivate || method.visibility !== "private"
    );
  }
  const section = defaultSectionVisibility(classNode, language);

  for (const node of bodyMembers(body, language)) {
    if (isMethodNode(node)) {
      recordMethod(methods, node, language, memberVisibility(node, language, section));
    }
  }

  return methods.filter(({ method }) => includePrivate || method.visibility !== "private");
}

/** Resolves a member's visibility from its declaration modifier, falling back to private in Java or the section default elsewhere. */
function memberVisibility(
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  section: MethodVisibility
): MethodVisibility {
  if (language === "cpp") return cppMemberAccess(node) ?? section;
  if (language === "java") return getJavaAccessModifier(node) ?? "private";

  if (language === "typescript" || language === "javascript") {
    // A `#name` field is private to the language itself, whatever else is declared.
    if (node.children.some((child) => child.type === "private_property_identifier")) {
      return "private";
    }

    const modifier = node.children.find((child) => child.type === "accessibility_modifier");
    return (modifier?.text as MethodVisibility | undefined) ?? section;
  }

  return section;
}

interface InventoryCounts {
  classes: number;
  functions: number;
  methods: number;
  exported: number;
}

/** Increments the appropriate counters based on item type. */
function countItem(item: InventoryItem, counts: InventoryCounts): void {
  if (item.exported) counts.exported++;
  counts.methods += item.methods?.length ?? 0;

  if (item.type === "class") {
    counts.classes++;
  } else if (item.type === "function") {
    counts.functions++;
  }
}

/** Aggregates inventory items into summary statistics. */
export function calculateSummary(inventory: FileInventory[]): CodeInventoryResult["summary"] {
  const counts: InventoryCounts = { classes: 0, functions: 0, methods: 0, exported: 0 };

  const allItems = inventory.flatMap((file) => file.items);
  for (const item of allItems) {
    countItem(item, counts);
  }

  return {
    total_files: inventory.length,
    total_classes: counts.classes,
    total_functions: counts.functions,
    total_methods: counts.methods,
    exported_symbols: counts.exported,
  };
}
