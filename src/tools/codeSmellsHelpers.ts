import type Parser from "tree-sitter";
import { walkSubtree } from "../lib/astWalker.js";
import type { SourceFile } from "../lib/sourceFileWalker.js";
import { parseCode } from "../lib/treeSitter.js";
import { getComments } from "../lib/treeSitterComments.js";
import type { CodeSmell, CodeSmellsResult, CodeSmellType, FileSmells } from "../types/index.js";
import { detectSmellsInComments, truncateText } from "./codeSmellMarkers.js";

export { SMELL_PATTERNS, detectSmellsInComments } from "./codeSmellMarkers.js";

/** Maximum number of smells per file to include in response. */
const MAX_SMELLS_PER_FILE = 50;

/** Options for building code smells result. */
export interface BuildCodeSmellsResultOptions {
  resolvedPath: string;
  isDirectory: boolean;
  files: FileSmells[];
  byType: Record<CodeSmellType, number>;
  totalFilesScanned: number;
  limit?: number;
}

/** Comment-based smell types (detected via regex in comments). */
export const COMMENT_SMELL_TYPES: CodeSmellType[] = [
  "todo",
  "fixme",
  "hack",
  "xxx",
  "bug",
  "unused",
  "deprecated",
];

/** Code-based smell types (detected via AST patterns). */
export const CODE_SMELL_TYPES: CodeSmellType[] = ["unsafe_cast"];

/** All supported smell types, combining comment-based and code-based detections. */
export const ALL_SMELL_TYPES: CodeSmellType[] = [
  "todo",
  "fixme",
  "hack",
  "xxx",
  "bug",
  "unused",
  "deprecated",
  "unsafe_cast",
];

/** Creates an empty smell counter for all smell types. */
export function createEmptySmellCounts(): Record<CodeSmellType, number> {
  return { todo: 0, fixme: 0, hack: 0, xxx: 0, bug: 0, unused: 0, deprecated: 0, unsafe_cast: 0 };
}

/** Increments smell counts based on detected smells. */
export function updateSmellCounts(
  byType: Record<CodeSmellType, number>,
  smells: CodeSmell[]
): void {
  for (const smell of smells) {
    byType[smell.type]++;
  }
}

/** Processes a single walked file for code smells. Returns FileSmells if any found, null otherwise. */
export async function processFileForSmells(
  file: SourceFile,
  typesToDetect: CodeSmellType[],
  includeText: boolean
): Promise<FileSmells | null> {
  const { relativePath, language, grammar, code } = file;

  try {
    const smells: CodeSmell[] = [];

    const commentTypesToDetect = typesToDetect.filter((t) => COMMENT_SMELL_TYPES.includes(t));
    if (commentTypesToDetect.length > 0) {
      const comments = await getComments(code, grammar);
      const commentSmells = detectSmellsInComments(
        comments,
        relativePath,
        commentTypesToDetect,
        includeText,
        grammar
      );
      smells.push(...commentSmells);
    }

    const codeTypesToDetect = typesToDetect.filter((t) => CODE_SMELL_TYPES.includes(t));
    if (codeTypesToDetect.length > 0 && (language === "typescript" || language === "javascript")) {
      const codeSmells = await detectCodeBasedSmells({
        content: code,
        grammar,
        filePath: relativePath,
        typesToDetect: codeTypesToDetect,
        includeText,
      });
      smells.push(...codeSmells);
    }

    return smells.length > 0 ? { path: relativePath, smells } : null;
  } catch {
    return null;
  }
}

/** Options for detecting code-based smells. */
interface DetectCodeSmellsOptions {
  content: string;
  grammar: SourceFile["grammar"];
  filePath: string;
  typesToDetect: CodeSmellType[];
  includeText: boolean;
}

/** Reports each requested unsafe cast with its source line and optional text. */
async function detectCodeBasedSmells(options: DetectCodeSmellsOptions): Promise<CodeSmell[]> {
  const { content, grammar, filePath, typesToDetect, includeText } = options;
  const smells: CodeSmell[] = [];

  if (typesToDetect.includes("unsafe_cast")) {
    const tree = await parseCode(content, grammar);
    if (tree) {
      const unsafeCasts = findUnsafeCasts(tree.rootNode, content);
      for (const cast of unsafeCasts) {
        smells.push({
          path: filePath,
          line: cast.line,
          type: "unsafe_cast",
          text: includeText ? truncateText(cast.text) : "<redacted>",
        });
      }
    }
  }

  return smells;
}

interface UnsafeCastMatch {
  line: number;
  text: string;
}

const assertions = ["as_expression", "type_assertion"];

/** Finds nested TypeScript assertions through `any` or `unknown`, reporting overlapping pairs once. */
function findUnsafeCasts(node: Parser.SyntaxNode, content: string): UnsafeCastMatch[] {
  const matches: UnsafeCastMatch[] = [];

  const overlapping = new Set<number>();
  const lines = content.split("\n");
  walkSubtree(node, (child) => {
    if (!assertions.includes(child.type)) return true;
    const inner = assertedOperand(child);
    if (!inner || !assertions.includes(inner.type)) return true;
    const target = assertedType(inner);
    if (target?.type !== "predefined_type" || !["any", "unknown"].includes(target.text))
      return true;

    if (!overlapping.has(child.id)) {
      const start = child.startPosition.row;
      matches.push({
        line: start + 1,
        text: lines
          .slice(start, child.endPosition.row + 1)
          .join("\n")
          .trim(),
      });
    }
    overlapping.add(inner.id);
    return true;
  });
  return matches;
}

/** Unwraps expression parentheses, whose named children can also include comments. */
function assertedOperand(node: Parser.SyntaxNode): Parser.SyntaxNode | undefined {
  let operand =
    (node.type === "type_assertion" ? node.lastNamedChild : node.firstNamedChild) ?? undefined;
  while (operand?.type === "parenthesized_expression") {
    operand = operand.namedChildren.find((child) => !child.isExtra);
  }
  return operand;
}

/** Unwraps type parentheses around an assertion's target type (`x as (unknown)`). */
function assertedType(node: Parser.SyntaxNode): Parser.SyntaxNode | undefined {
  let type =
    node.type === "type_assertion"
      ? node.firstNamedChild?.namedChildren.find((c) => !c.isExtra)
      : (node.lastNamedChild ?? undefined);
  while (type?.type === "parenthesized_type") {
    type = type.namedChildren.find((child) => !child.isExtra);
  }
  return type;
}

/** Constructs the code smells result object. */
export function buildCodeSmellsResult(options: BuildCodeSmellsResultOptions): CodeSmellsResult {
  const { resolvedPath, isDirectory, files, byType, totalFilesScanned, limit } = options;
  const totalSmells = Object.values(byType).reduce((sum, count) => sum + count, 0);
  const sortedFiles = files.sort((a, b) => b.smells.length - a.smells.length);
  const limitedFiles = limit !== undefined ? sortedFiles.slice(0, limit) : sortedFiles;

  const cappedFiles = limitedFiles.map((file) => ({
    ...file,
    smells: file.smells.slice(0, MAX_SMELLS_PER_FILE),
  }));

  return {
    path: resolvedPath,
    is_directory: isDirectory,
    files: cappedFiles,
    summary: {
      total_files_scanned: totalFilesScanned,
      files_with_smells: files.length,
      total_smells: totalSmells,
      by_type: byType,
    },
  };
}
