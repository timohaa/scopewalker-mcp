import { basename, dirname, relative, sep } from "node:path";
import ignore from "ignore";
import type { ErrorResponse, LineStats } from "../types/index.js";
import { matchesExtension, normalizeExtensions } from "./extensions.js";
import { DEFAULT_IGNORE_PATTERNS } from "./glob.js";
import { collectTokeiOutput, toAnalysisResult } from "./tokeiCollect.js";

// Tokei JSON output structure
export interface TokeiLanguageStats {
  blanks: number;
  code: number;
  comments: number;
  reports: TokeiFileReport[];
}

export interface TokeiFileReport {
  name: string;
  stats: ReportStats;
}

interface ReportStats {
  blanks: number;
  code: number;
  comments: number;
  blobs?: Record<string, ReportStats>;
}

/** Sums the host lines and each embedded language in a physical file. */
function countReportLines(stats: ReportStats): LineStats {
  let { blanks, code, comments } = stats;
  for (const blob of Object.values(stats.blobs ?? {})) {
    const child = countReportLines(blob);
    blanks += child.blank;
    code += child.code;
    comments += child.comment;
  }
  return { total: blanks + code + comments, code, blank: blanks, comment: comments };
}

/** Expresses a report name relative to a directory with `/` separators on every platform. */
function relativeName(base: string, name: string): string {
  return relative(base, name).split(sep).join("/");
}

/** Yields one host file per report, including lines of embedded languages. */
export function* fileReports(
  data: TokeiOutput,
  base: string
): Generator<{ name: string; path: string; lines: LineStats }> {
  for (const language of Object.values(data)) {
    for (const { name, stats } of language.reports) {
      yield { name, path: relativeName(base, name) || name, lines: countReportLines(stats) };
    }
  }
}

export type TokeiOutput = Record<string, TokeiLanguageStats>;

export interface TokeiOptions {
  isDirectory: boolean;
  maxDepth?: number | undefined;
  extensions?: string[] | undefined;
  exclude?: string[] | undefined;
  includeHidden?: boolean | undefined;
  /** The tool request's cancellation signal; analyze kills tokei and throws its reason once it fires. */
  signal?: AbortSignal | undefined;
}

export interface TokeiResult {
  success: true;
  data: TokeiOutput;
}

export interface TokeiError {
  success: false;
  error: ErrorResponse;
}

export type TokeiAnalysisResult = TokeiResult | TokeiError;

/**
 * Analyzes line counts using tokei CLI.
 * Tokei must be installed on the system.
 *
 * Streams stdout via spawn instead of execFile so an oversized tree fails
 * with a clear, structured error (output size or timeout) instead of a
 * generic maxBuffer crash.
 */
export async function analyze(path: string, options: TokeiOptions): Promise<TokeiAnalysisResult> {
  // Tokei matches exclusions against the supplied target and its descendants.
  const cwd = options.isDirectory ? path : dirname(path);
  const target = options.isDirectory ? "." : `./${basename(path)}`;
  const { cli, rules } = splitExcludes(options.exclude ?? []);
  options.signal?.throwIfAborted();
  const result = await collectTokeiOutput(
    buildArgs(target, { ...options, exclude: cli }),
    cwd,
    options.signal
  );
  // A cancelled run was killed, so its outcome is not a scan failure to report.
  options.signal?.throwIfAborted();
  const analysis = toAnalysisResult(result, path, cwd);
  if (analysis.success) {
    // Reports are filtered by file extension here; tokei's --types flag takes language names.
    const extensions = normalizeExtensions(options.extensions);
    const excluded = ignore({ ignorecase: false }).add(rules);
    for (const language of Object.values(analysis.data)) {
      language.reports = language.reports.filter(
        (report) =>
          matchesExtension(report.name, extensions) &&
          !excluded.ignores(relativeName(cwd, report.name))
      );
    }
  }
  return analysis;
}

/**
 * Splits exclude patterns into those tokei applies and those matched on its output.
 *
 * Tokei has no un-ignore rule, so `--exclude=!README.md` re-includes nothing. Caller
 * patterns that hold a negation are therefore matched here as one ordered gitignore
 * list, the way `findFiles` reads them. The default patterns stay with tokei because
 * `findFiles` never lets a caller pattern reopen them.
 */
function splitExcludes(exclude: string[]): { cli: string[]; rules: string[] } {
  /** True for the server's built-in ignore patterns, which tokei always applies. */
  const isDefault = (pattern: string): boolean => DEFAULT_IGNORE_PATTERNS.includes(pattern);
  const custom = exclude.filter((pattern) => !isDefault(pattern));
  return custom.some((pattern) => pattern.startsWith("!"))
    ? { cli: exclude.filter(isDefault), rules: custom }
    : { cli: exclude, rules: [] };
}

/** Builds CLI arguments for tokei invocation. */
function buildArgs(path: string, options: TokeiOptions): string[] {
  const args = [path, "--output", "json"];

  for (const pattern of options.exclude ?? []) {
    // A blank gitignore pattern matches nothing, but tokei reads it as "exclude everything".
    if (pattern.trim() !== "") args.push(`--exclude=${pattern}`);
  }

  if (options.isDirectory && options.maxDepth !== undefined) {
    args.push(`--exclude=/${"*/".repeat(options.maxDepth)}`);
  }

  if (options.includeHidden === true) {
    args.push("--hidden");
  }

  return args;
}
