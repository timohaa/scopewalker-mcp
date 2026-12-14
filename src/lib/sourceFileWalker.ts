import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SupportedLanguage } from "../types/index.js";
import { isFileWithinSizeLimit } from "../utils/fileGuards.js";
import { detectGrammar } from "./treeSitter.js";
import { analysisLanguage, type GrammarId } from "./treeSitterGrammars.js";

/** One readable source file, resolved and language-detected. */
export interface SourceFile {
  fullPath: string;
  /** Path as reported in tool output: relative when scanning a directory. */
  relativePath: string;
  language: SupportedLanguage;
  grammar: GrammarId;
  code: string;
}

/** The files one scan covers: discovered paths, where they resolve from, and the yield cap. */
export interface SourceScan {
  filePaths: string[];
  /** Directory the paths are relative to; ignored when `isDirectory` is false. */
  basePath: string;
  /** True when `filePaths` are relative to `basePath`; false when they are already full paths. */
  isDirectory: boolean;
  /** Stop after this many files are yielded; undefined or non-positive means no cap. */
  maxFiles?: number | undefined;
  /** The tool request's cancellation signal; the walk throws its reason once it fires. */
  signal?: AbortSignal | undefined;
}

/** Reads a file's text, or returns null when it is oversized or unreadable. */
async function readIfWithinLimit(fullPath: string): Promise<string | null> {
  try {
    if (!(await isFileWithinSizeLimit(fullPath))) return null;
    return await readFile(fullPath, "utf-8");
  } catch {
    return null;
  }
}

/**
 * Yields every readable, supported, within-size-limit file from a scan list,
 * stopping after `maxFiles` of them.
 *
 * This is a generator because callers accumulate different result shapes, so a
 * single reduction would not fit all of them.
 *
 * Files are skipped, not reported, when the language is unrecognised, the file
 * exceeds the size guard, or the read fails; a scan must survive an unreadable
 * file. The yield sits outside the try so that a throw from the *caller's*
 * analysis propagates instead of being mistaken for an unreadable file.
 *
 * `maxFiles` counts files yielded, not paths consumed, so a file with an
 * unsupported extension (a README) does not spend the budget. Being lazy, the
 * generator also stops reading once the caller has enough.
 *
 * A cancelled request makes the walk throw the signal's reason before the next
 * file, so the caller's analysis stops instead of running for a discarded reply.
 * The check runs before the loop too, so a scan of no files still honours it.
 */
export async function* walkSourceFiles({
  filePaths,
  basePath,
  isDirectory,
  maxFiles,
  signal,
}: SourceScan): AsyncGenerator<SourceFile> {
  const capped = maxFiles !== undefined && maxFiles > 0;
  let yielded = 0;
  signal?.throwIfAborted();

  for (const filePath of filePaths) {
    signal?.throwIfAborted();
    if (capped && yielded >= maxFiles) return;

    const fullPath = isDirectory ? join(basePath, filePath) : filePath;
    const relativePath = isDirectory ? filePath : fullPath;
    const byExtension = detectGrammar(fullPath);

    if (!byExtension) continue;

    const code = await readIfWithinLimit(fullPath);
    if (code === null) continue;

    // A `.h` header can be C++; only the content can tell.
    const grammar = detectGrammar(fullPath, code) ?? byExtension;
    yielded++;
    yield { fullPath, relativePath, language: analysisLanguage(grammar), grammar, code };
  }
}
