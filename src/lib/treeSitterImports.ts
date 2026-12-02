import type Parser from "tree-sitter";
import type { SupportedLanguage } from "../types/index.js";
import { walkSubtree } from "./astWalker.js";
import { parseCode } from "./treeSitter.js";
import { analysisLanguage, type GrammarId } from "./treeSitterGrammars.js";

// Top-level import nodes are counted directly; Go's grouped `import (...)` block
// is the exception, since processGoImportDeclaration below counts its nested
// import_spec children individually rather than the declaration as a whole.
const IMPORT_NODE_TYPES: Record<SupportedLanguage, string[]> = {
  typescript: ["import_statement", "call_expression"],
  javascript: ["import_statement", "call_expression"],
  python: ["import_statement", "import_from_statement", "future_import_statement"],
  go: ["import_declaration"],
  rust: ["use_declaration"],
  java: ["import_declaration"],
  c: ["preproc_include"],
  cpp: ["preproc_include"],
  ruby: ["call"], // require/require_relative calls
};

/**
 * Counts import/dependency statements using AST analysis, so comments and
 * string contents are never mistaken for import syntax.
 */
export async function countImports(code: string, grammar: GrammarId): Promise<number> {
  const tree = await parseCode(code, grammar);
  if (tree === null) {
    return 0;
  }

  const language = analysisLanguage(grammar);
  const importTypes = IMPORT_NODE_TYPES[language];
  let count = 0;

  walkSubtree(
    tree.rootNode,
    (node) =>
      !processImportNode(node, language, importTypes, () => {
        count++;
      })
  );

  return count;
}

/** Checks if a JS/TS call_expression is a require() call. */
function isRequireCall(node: Parser.SyntaxNode): boolean {
  const callee = node.children.find((c) => c.type === "identifier");
  return callee?.text === "require";
}

/** Checks if a Ruby call is a require/require_relative call. */
function isRubyRequireCall(node: Parser.SyntaxNode): boolean {
  if (node.childForFieldName("receiver") !== null) return false;
  const method = node.childForFieldName("method");
  return method?.text === "require" || method?.text === "require_relative";
}

/** Extracts import_spec nodes from an import_spec_list. */
function getImportSpecsFromList(listNode: Parser.SyntaxNode): Parser.SyntaxNode[] {
  return listNode.children.filter((spec) => spec.type === "import_spec");
}

/** Processes Go import_declaration by counting individual import_spec nodes. */
function processGoImportDeclaration(
  node: Parser.SyntaxNode,
  callback: (node: Parser.SyntaxNode) => void
): void {
  for (const child of node.children) {
    if (child.type === "import_spec") {
      callback(child);
    } else if (child.type === "import_spec_list") {
      getImportSpecsFromList(child).forEach(callback);
    }
  }
}

/**
 * Checks if node is an import and invokes callback if so.
 * Returns true if node was handled (to skip further recursion for Go imports).
 */
function processImportNode(
  node: Parser.SyntaxNode,
  language: SupportedLanguage,
  importTypes: string[],
  callback: (node: Parser.SyntaxNode) => void
): boolean {
  if (!importTypes.includes(node.type)) {
    return false;
  }

  if (node.type === "call_expression") {
    if (isRequireCall(node)) callback(node);
  } else if (node.type === "call" && language === "ruby") {
    if (isRubyRequireCall(node)) callback(node);
  } else if (node.type === "import_declaration" && language === "go") {
    processGoImportDeclaration(node, callback);
    return true;
  } else {
    callback(node);
  }

  return false;
}
