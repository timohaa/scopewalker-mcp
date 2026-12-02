import type Parser from "tree-sitter";
import type { SupportedLanguage } from "../types/index.js";

// Go's spec exports an identifier when its first character is an uppercase
// letter, tested against Unicode's Lu category rather than the ASCII range.
const GO_EXPORTED = /^\p{Lu}/u;

/** Reads a Rust `visibility_modifier`, e.g. `pub` or `pub(crate)`. */
function getRustVisibility(node: Parser.SyntaxNode): string | null {
  const modifier = node.children.find((child) => child.type === "visibility_modifier");
  return modifier?.text ?? null;
}

/** Checks for a Rust `trait` block or an `impl Trait for Type` block. */
export function isTraitScope(node: Parser.SyntaxNode): boolean {
  if (node.type === "trait_item") return true;
  return node.type === "impl_item" && node.childForFieldName("trait") !== null;
}

/**
 * Checks for a Rust function declared inside a trait scope.
 *
 * Such functions carry no `pub` of their own because they take the trait's
 * visibility, so a missing keyword says nothing about whether they are private.
 * They sit one `declaration_list` below the trait or impl, so no ancestor walk
 * is needed.
 */
function isRustTraitMember(node: Parser.SyntaxNode): boolean {
  if (node.type !== "function_item" && node.type !== "function_signature_item") return false;
  const list = node.parent;
  if (list?.type !== "declaration_list" || list.parent === null) return false;
  return isTraitScope(list.parent);
}

/** Returns explicit Java access or the implicit public access of interface members. */
export function getJavaAccessModifier(
  node: Parser.SyntaxNode
): "public" | "private" | "protected" | null {
  const modifiers = node.children.find((child) => child.type === "modifiers");

  for (const child of modifiers?.children ?? []) {
    if (child.type === "public" || child.type === "private" || child.type === "protected") {
      return child.type;
    }
  }
  return node.parent?.type === "interface_body" ? "public" : null;
}

export const PYTHON_DUNDER = /^__\w+__$/;

/** Applies the leading-underscore convention, including Python protocol names. */
function privateName(name: string, node: Parser.SyntaxNode, language: SupportedLanguage): boolean {
  if (language === "python" && node.type === "function_definition" && PYTHON_DUNDER.test(name))
    return false;
  return name.startsWith("_");
}

/** Determines if a symbol is private based on naming conventions or access modifiers. */
export function isPrivateSymbol(
  name: string,
  node: Parser.SyntaxNode,
  language: SupportedLanguage
): boolean {
  if (privateName(name, node, language)) return true;

  // Unexported is the only private Go has, so capitalization settles both this
  // and isExported — there is no third state to distinguish.
  if (language === "go") return !GO_EXPORTED.test(name);

  if (language === "rust") return !isRustTraitMember(node) && getRustVisibility(node) !== "pub";

  if (language === "typescript" || language === "javascript") {
    return node.children.some(
      (child) => child.type === "accessibility_modifier" && child.text === "private"
    );
  }

  // Java's default access is package-private, so an absent modifier is a positive
  // statement that the symbol is not part of the type's outside-facing API.
  if (language === "java") {
    const access = getJavaAccessModifier(node);
    return access === "private" || access === null;
  }

  return false;
}

/** Finds the node that holds a declaration, which is where an `export` keyword sits. */
function declarationHolder(node: Parser.SyntaxNode): Parser.SyntaxNode | null | undefined {
  const parent = node.type === "variable_declarator" ? node.parent?.parent : node.parent;
  // `export declare class K` wraps the declaration in an ambient_declaration.
  return parent?.type === "ambient_declaration" ? parent.parent : parent;
}

/** Checks if a node is exported based on language convention or export keywords. */
export function isExported(
  name: string,
  node: Parser.SyntaxNode,
  language: SupportedLanguage
): boolean {
  const parent = declarationHolder(node);
  if (!parent) return false;

  if (language === "go") return GO_EXPORTED.test(name);

  // `pub(crate)` and `pub(super)` confine a symbol to its own crate or module,
  // so only a bare `pub` puts it on the public API surface.
  if (language === "rust") return getRustVisibility(node) === "pub";

  // Java's `public` modifier serves as the declaration-site export marker.
  if (language === "java") return getJavaAccessModifier(node) === "public";

  if (
    parent.type === "export_statement" ||
    parent.type === "export_declaration" ||
    parent.type === "named_exports"
  ) {
    return inExportedNamespaces(parent);
  }

  if (language === "python") return isPythonModuleLevel(parent);

  return false;
}

/**
 * Checks that every TypeScript namespace around an `export` is itself exported.
 *
 * `namespace Internal { export function f() {} }` exports `f` to the rest of
 * the file only, and `declare module "ext" { export ... }` describes another
 * module's exports.
 */
function inExportedNamespaces(exportNode: Parser.SyntaxNode): boolean {
  for (let scope = exportNode.parent; scope; scope = scope.parent) {
    if (scope.type !== "internal_module" && scope.type !== "module") continue;
    const holder =
      scope.parent?.type === "ambient_declaration" ? scope.parent.parent : scope.parent;
    if (holder?.type !== "export_statement") return false;
  }
  return true;
}

/**
 * Checks that a Python definition sits at module scope.
 *
 * A decorator wraps the definition in a `decorated_definition`, so the module is
 * the definition's grandparent rather than its parent whenever one is applied.
 */
function isPythonModuleLevel(parent: Parser.SyntaxNode): boolean {
  if (parent.type === "module") return true;

  return parent.type === "decorated_definition" && parent.parent?.type === "module";
}
