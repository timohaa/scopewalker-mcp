import type Parser from "tree-sitter";
import { walkSubtree } from "./astWalker.js";
import { parseCode } from "./treeSitter.js";
import type { GrammarId } from "./treeSitterGrammars.js";

export interface CommentInfo {
  startLine: number;
  endLine: number;
  /** 0-based column where the comment starts on its first line. */
  startColumn: number;
  /** 0-based column just past the comment's end on its last line. */
  endColumn: number;
  text: string;
}

/**
 * Builds the 1-based line range, 0-based column range and text for one comment node.
 * A node that ends at column 0 of a later row ends on the previous line.
 */
function toCommentInfo(node: Parser.SyntaxNode): CommentInfo {
  const { row, column } = node.endPosition;
  const endsAtNewline = column === 0 && row > node.startPosition.row;
  const text = node.text;
  const lastLine = endsAtNewline ? (text.split(/\r?\n/).at(-2) ?? "") : "";
  return {
    startLine: node.startPosition.row + 1,
    endLine: endsAtNewline ? row : row + 1,
    startColumn: node.startPosition.column,
    endColumn: endsAtNewline
      ? lastLine.length + (row === node.startPosition.row + 1 ? node.startPosition.column : 0)
      : column,
    text,
  };
}

/**
 * Extracts comment nodes from parsed code.
 * Returns line ranges for each comment for accurate counting.
 */
export async function getComments(code: string, grammar: GrammarId): Promise<CommentInfo[]> {
  const tree = await parseCode(code, grammar);
  if (tree === null) {
    return [];
  }

  const comments: CommentInfo[] = [];
  walkSubtree(tree.rootNode, (node) => {
    // Node type names for comments vary by grammar.
    if (node.type === "comment" || node.type === "line_comment" || node.type === "block_comment") {
      comments.push(toCommentInfo(node));
    }
    return true;
  });
  return comments;
}
