import type Parser from "tree-sitter";
import { MAX_WALK_DEPTH } from "../lib/astWalker.js";
import type {
  DeadCodeCandidate,
  DeadCodeSymbolType,
  InventoryItem,
  MethodInfo,
  SupportedLanguage,
} from "../types/index.js";
import { collectGoMethods } from "./codeInventoryGoMethods.js";
import { extractItems } from "./codeInventoryHelpers.js";
import { getJavaAccessModifier } from "./codeInventoryVisibility.js";
import {
  hasBaseClass,
  hasTokenPasting,
  isExcludedDeclaration,
  isExcludedName,
  isTraitScope,
} from "./deadCodeExclusions.js";
import { tokenize } from "./deadCodeReferences.js";
import {
  type FileScope,
  hasHashName,
  hasPrivateModifier,
  isHeaderFile,
  isModuleFile,
  symbolScope,
} from "./deadCodeScope.js";

// Node types that put a declaration inside a body rather than at file level.
// Only file-level symbols and private class members are in scope; a binding
// inside a function is the linter's job, not this tool's.
const NESTING_TYPES = new Set([
  "function_declaration",
  "function_definition",
  "function_item",
  "function_expression",
  "generator_function",
  "generator_function_declaration",
  "arrow_function",
  "lambda",
  "closure_expression",
  "method_definition",
  "method_declaration",
  "method",
  "singleton_method",
  "public_method_definition",
  // TS/JS and Java static initializers.
  "class_static_block",
  "static_initializer",
  "constructor_declaration",
  "compact_constructor_declaration",
  // C++ and Java lambdas.
  "lambda_expression",
  // A Rust const or static can initialize from a block that declares items.
  "const_item",
  "static_item",
]);

/**
 * Checks for a subtree that can hold no candidate: a function body, a
 * TypeScript `declare` block that declares no code, a Java block, or a Rust
 * trait scope. Java type bodies are not `block` nodes, so any block the walk
 * reaches is an initializer whose declarations are local.
 */
function isOpaqueSubtree(node: Parser.SyntaxNode, language: SupportedLanguage): boolean {
  if (NESTING_TYPES.has(node.type) || node.type === "ambient_declaration") return true;
  if (language === "java" && node.type === "block") return true;
  return language === "rust" && isTraitScope(node);
}

/**
 * Visits every node that may declare a candidate, skipping opaque subtrees.
 *
 * Pruning replaces an ancestor check per node: tree-sitter resolves `.parent`
 * by walking down from the root, so asking each node for its ancestors made
 * discovery quadratic on deeply nested input and tripped the size guards.
 */
function walkDeclarations(
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  visit: (node: Parser.SyntaxNode) => void,
  depth = 0
): void {
  if (depth > MAX_WALK_DEPTH) return;
  visit(node);
  if (isOpaqueSubtree(node, language)) return;
  for (const child of node.children) {
    walkDeclarations(child, language, visit, depth + 1);
  }
}

/**
 * Reduces a declared name to the token its references are counted under.
 * Ruby's `valid?` is written `valid` at every call site, and a C++ out-of-line
 * definition (`Widget::resize`) names a member declared elsewhere, so it is
 * dropped rather than counted twice.
 */
function candidateKey(name: string): string | null {
  if (name.includes("::")) return null;
  return tokenize(name)[0] ?? null;
}

interface FileContext {
  file: string;
  language: SupportedLanguage;
  scope: FileScope;
  methodNodes: Map<MethodInfo, Parser.SyntaxNode>;
}

/** Builds a candidate unless the name has no token or a rule excludes the declaration. */
function makeCandidate(
  node: Parser.SyntaxNode,
  name: string,
  type: DeadCodeSymbolType,
  line: number,
  context: FileContext
): DeadCodeCandidate | null {
  const key = candidateKey(name);
  if (key === null) return null;
  if (isExcludedDeclaration(node, name, context.language, type)) return null;

  return {
    file: context.file,
    name,
    type,
    line,
    key,
    scope: symbolScope(node, name, context.language, type, context.scope),
  };
}

/**
 * Checks whether a private method may be a hook its base class calls by name.
 *
 * Java's `private` cannot override, TypeScript rejects a `private` member
 * that clashes with a typed base member, and a `#name` is unreachable outside
 * its own class body, so those three stay candidates. Any
 * other private method of a subclass, and anything marked `override`, may be
 * the target of a call that lives in an unscanned base.
 */
function isBaseClassHook(
  node: Parser.SyntaxNode,
  classNode: Parser.SyntaxNode,
  language: SupportedLanguage
): boolean {
  if (language === "java") {
    return (
      hasBaseClass(classNode, language) &&
      getJavaAccessModifier(node) === null &&
      node.children
        .find((child) => child.type === "modifiers")
        ?.children.some((child) => child.type === "static") !== true
    );
  }
  if (node.children.some((child) => child.type === "override_modifier")) return true;
  if (!hasBaseClass(classNode, language) || hasHashName(node)) return false;
  return !(language === "typescript" && hasPrivateModifier(node));
}

/** Collects a class's private methods, which nothing outside the class can reach. */
function collectPrivateMethods(
  classNode: Parser.SyntaxNode,
  methods: MethodInfo[],
  context: FileContext
): DeadCodeCandidate[] {
  const candidates: DeadCodeCandidate[] = [];

  for (const method of methods) {
    if (method.visibility !== "private") continue;

    // Without the node the annotation and hook rules cannot be applied, so the
    // method is left out rather than reported on incomplete information.
    const node = context.methodNodes.get(method);
    if (!node || isBaseClassHook(node, classNode, context.language)) continue;

    const candidate = makeCandidate(node, method.name, "method", method.line, context);
    if (candidate) candidates.push(candidate);
  }

  return candidates;
}

/** Collects Go's unexported receiver methods, which its package alone can reach. */
function collectGoMethodCandidates(
  root: Parser.SyntaxNode,
  context: FileContext
): DeadCodeCandidate[] {
  const candidates: DeadCodeCandidate[] = [];

  for (const { method } of collectGoMethods(root, context.file, true)) {
    if (method.visibility !== "private") continue;
    if (isExcludedName(method.name, "go", "method")) continue;

    const key = candidateKey(method.name);
    if (key === null) continue;

    candidates.push({
      file: context.file,
      name: method.name,
      type: "method",
      line: method.line,
      key,
      scope: "package",
    });
  }

  return candidates;
}

/** Adds the item declared at a node, plus its private methods when it is a class. */
function collectFromNode(
  node: Parser.SyntaxNode,
  item: InventoryItem,
  context: FileContext,
  into: DeadCodeCandidate[]
): void {
  const candidate = makeCandidate(node, item.name, item.type, item.line, context);
  if (candidate) into.push(candidate);

  if (item.type === "class" && item.methods) {
    into.push(...collectPrivateMethods(node, item.methods, context));
  }
}

/** Reads the file-level facts the scope rules need. */
function fileScopeOf(
  root: Parser.SyntaxNode,
  language: SupportedLanguage,
  relativePath: string
): FileScope {
  const isScript = language === "typescript" || language === "javascript";
  const isC = language === "c" || language === "cpp";
  return {
    isModule: isScript && isModuleFile(root),
    isHeader: isC && isHeaderFile(relativePath),
  };
}

/** Collects every symbol in one file that dead-code detection may report. */
export function collectCandidates(
  root: Parser.SyntaxNode,
  language: SupportedLanguage,
  relativePath: string,
  code: string
): DeadCodeCandidate[] {
  const isC = language === "c" || language === "cpp";
  if (isC && hasTokenPasting(code)) return [];

  const context: FileContext = {
    file: relativePath,
    language,
    methodNodes: new Map(),
    scope: fileScopeOf(root, language, relativePath),
  };

  const candidates: DeadCodeCandidate[] = [];

  walkDeclarations(root, language, (node) => {
    for (const item of extractItems(node, language, true, context.methodNodes))
      collectFromNode(node, item, context, candidates);
  });

  if (language === "go") {
    candidates.push(...collectGoMethodCandidates(root, context));
  }

  return candidates;
}
