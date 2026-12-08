import type Parser from "tree-sitter";
import { walkNode } from "../lib/astWalker.js";
import type {
  DocumentationCoverageResult,
  FileDocumentation,
  SupportedLanguage,
  UndocumentedItem,
} from "../types/index.js";
import { findDocAbove, hasTrailingDoc } from "./documentationCoverageAdjacency.js";
import { cSymbolKey, cVisibility, type CVisibility } from "./documentationCoverageCppScope.js";
import { cFunctionVariant, cSignature } from "./documentationCoverageCppSignature.js";
import { isCFamily, hasPythonDocstring } from "./documentationCoverageLanguageUtils.js";
import { documentableTargets } from "./documentationCoverageNodeDetection.js";

/** Configuration for building documentation coverage result. */
export interface CoverageConfig {
  resolvedPath: string;
  summaryOnly: boolean;
  limit?: number;
}

/** Coverage data collected from file analysis. */
export interface CoverageData {
  byFile: FileDocumentation[];
  undocumentedItems: UndocumentedItem[];
  totalDocumented: number;
  totalUndocumented: number;
  /** Supported files that were never parsed, so their symbols are in no total. */
  filesSkipped: number;
  filesScanned: number;
}

/** One documentable symbol found in a file. */
export interface DocSymbol {
  item: UndocumentedItem;
  documented: boolean;
  /** C/C++ only: joins a header declaration with its definition in another file. */
  key: string | null;
  visibility: CVisibility;
  /** C++ only: the parameter types, which a declaration shares with its definition. */
  signature: string;
  /** C/C++ only: tells apart functions that share a name and a signature. */
  variant: string;
  /** True for a function with a body. */
  definition: boolean;
}

/** Result of analyzing a single file's documentation coverage. */
export interface FileAnalysis {
  symbols: DocSymbol[];
}

/** Checks the documentation attached to this declaration. */
export function hasDocumentation(
  node: Parser.SyntaxNode,
  lines: string[],
  language: SupportedLanguage
): boolean {
  if (language === "python") return hasPythonDocstring(node);
  if (hasTrailingDoc(node, language)) return true;

  return findDocAbove(node, lines, language);
}

/** Options for analyzing documentation coverage of a single file. */
export interface FileAnalysisOptions {
  rootNode: Parser.SyntaxNode;
  lines: string[];
  language: SupportedLanguage;
  filePath: string;
}

/**
 * Analyzes a file's AST and returns every documentable symbol in it.
 * Counting happens later, once C/C++ declarations are joined across files.
 */
export function analyzeFileDocumentation(options: FileAnalysisOptions): FileAnalysis {
  const { rootNode, lines, language, filePath } = options;
  const cFamily = isCFamily(language);
  const symbols: DocSymbol[] = [];

  walkNode(rootNode, (node) => {
    for (const { target: docTarget, fn } of documentableTargets(node)) {
      const { name, type, lineCount } = docTarget;
      symbols.push({
        item: { path: filePath, name, type, line: node.startPosition.row + 1, lines: lineCount },
        documented: hasDocumentation(node, lines, language),
        key: cFamily ? cSymbolKey(node, name, type === "class") : null,
        visibility: cFamily ? cVisibility(node) : "external",
        signature: language === "cpp" ? cSignature(node, fn) : "",
        variant: cFamily ? cFunctionVariant(node, fn) : "",
        definition:
          node.type === "function_definition" &&
          !node.children.some((c) => c.type === "pure_virtual_clause"),
      });
    }
  });

  return { symbols };
}

/** Constructs the documentation coverage result object. */
export function buildDocumentationCoverageResult(
  config: CoverageConfig,
  data: CoverageData
): DocumentationCoverageResult {
  const { resolvedPath, summaryOnly, limit } = config;
  const { byFile, undocumentedItems, totalDocumented, totalUndocumented, filesSkipped } = data;

  const totalSymbols = totalDocumented + totalUndocumented;
  const scanComplete = filesSkipped === 0;
  // Nothing analyzed is full coverage only when nothing was left out: a file
  // skipped by the size guard must not read as 100% documented.
  const emptyPercentage = scanComplete ? 100 : 0;
  const percentage =
    totalSymbols > 0 ? Math.round((totalDocumented / totalSymbols) * 1000) / 10 : emptyPercentage;

  let limitedItems = undocumentedItems;
  let itemsTruncated = false;
  if (limit !== undefined && undocumentedItems.length > limit) {
    limitedItems = undocumentedItems.slice(0, limit);
    itemsTruncated = true;
  }

  const result: DocumentationCoverageResult = {
    path: resolvedPath,
    coverage: {
      documented: totalDocumented,
      undocumented: totalUndocumented,
      percentage,
    },
    undocumented_items: summaryOnly ? [] : limitedItems,
    by_file: summaryOnly ? [] : byFile,
    summary: {
      files_analyzed: data.filesScanned,
      files_skipped: filesSkipped,
      scan_complete: scanComplete,
      total_symbols: totalSymbols,
      fully_documented_files: byFile.filter((f) => f.undocumented === 0).length,
      zero_documentation_files: byFile.filter((f) => f.documented === 0).length,
    },
  };

  if (itemsTruncated && !summaryOnly && limit !== undefined) {
    result.truncated = {
      items: limit,
      total: undocumentedItems.length,
    };
  }

  return result;
}
