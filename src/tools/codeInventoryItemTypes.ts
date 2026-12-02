import type Parser from "tree-sitter";
import type { InventoryItem } from "../types/index.js";
import { isRecordDefinition } from "./codeInventoryCpp.js";

/**
 * Classifies a Go type spec or alias by the shape it names.
 * Struct shapes inventory as classes; other shapes as interfaces.
 */
function getGoTypeSpecKind(node: Parser.SyntaxNode): InventoryItem["type"] {
  const isStruct = node.children.some((c) => c.type === "struct_type");
  return isStruct ? "class" : "interface";
}

const NODE_TYPE_MAP: Partial<Record<string, InventoryItem["type"]>> = {
  class_declaration: "class",
  class_definition: "class",
  class: "class",
  class_specifier: "class",
  abstract_class_declaration: "class",
  // Records group fields and (in C++/Rust) behavior, so they inventory as classes.
  struct_specifier: "class",
  union_specifier: "class",
  struct_item: "class",
  record_declaration: "class",
  generator_function_declaration: "function",
  function_declaration: "function",
  // A TypeScript `declare function`, or an overload signature of a function.
  function_signature: "function",
  function_definition: "function",
  function_item: "function",
  arrow_function: "function",
  interface_declaration: "interface",
  type_alias_declaration: "interface",
  trait_item: "interface",
  enum_declaration: "enum",
  enum_definition: "enum",
  enum_specifier: "enum",
  enum_item: "enum",
  // Go names each constant on its own spec, so a grouped `const (...)` block
  // yields one item per spec rather than one for the whole declaration.
  const_spec: "constant",
  const_item: "constant",
  static_item: "constant",
  variable_declaration: "constant",
};

/**
 * Detects functions that are really class members.
 * Python and C/C++ reuse function_definition for both, so only the parent
 * distinguishes them; members are already listed under their class.
 */
function isClassMember(node: Parser.SyntaxNode): boolean {
  if (node.type !== "function_definition") return false;

  // A decorator wraps the def, so a decorated method sits one level further out.
  let parent = node.parent?.type === "decorated_definition" ? node.parent.parent : node.parent;
  while (parent?.type === "template_declaration") parent = parent.parent;
  if (parent?.type === "field_declaration_list") return true;

  return parent?.type === "block" && parent.parent?.type === "class_definition";
}

/**
 * Detects a Rust function declared inside a `trait` body.
 * Those are listed as members of the trait, so they must not also stand alone.
 */
function isTraitMember(node: Parser.SyntaxNode): boolean {
  if (node.type !== "function_item" && node.type !== "function_signature_item") return false;

  const list = node.parent;
  return list?.type === "declaration_list" && list.parent?.type === "trait_item";
}

/**
 * Classifies node types the shared NODE_TYPE_MAP cannot: those whose kind
 * depends on inspecting children (TS/JS bindings, Go type specs) or on
 * enclosing scope (Ruby module-level defs vs. class members).
 */
function classifySpecialNodeType(node: Parser.SyntaxNode): InventoryItem["type"] | null {
  // Like const_spec, each Go type spec yields its own item, including grouped declarations.
  if (node.type === "type_spec" || node.type === "type_alias") {
    return getGoTypeSpecKind(node);
  }

  return null;
}

/** Maps AST node types to inventory item types (class, function, interface, etc.). */
export function getItemType(node: Parser.SyntaxNode): InventoryItem["type"] | null {
  if (isClassMember(node) || isTraitMember(node)) return null;

  // A C/C++ record node names an existing type as often as it declares one.
  if (!isRecordDefinition(node)) return null;

  const mapped = NODE_TYPE_MAP[node.type];
  if (mapped) return mapped;

  return classifySpecialNodeType(node);
}
