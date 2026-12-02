import type { PathValidationSuccess } from "../utils/paths.js";
import { matchesExtension, normalizeExtensions } from "./extensions.js";
import { findFiles } from "./glob.js";

/** The file-selection arguments every scanning tool accepts. */
interface ScanFilters {
  include_hidden?: boolean | undefined;
  ignore_patterns?: string[] | undefined;
  extensions?: string[] | undefined;
  max_depth?: number | undefined;
}

/**
 * Lists the paths one tool call scans, in the form `walkSourceFiles` expects:
 * relative to the directory for a directory target, the full path for a file.
 *
 * A single file is still subject to `extensions`, so a file target returns the
 * same answer as its directory would for that file.
 */
export async function findScanFiles(
  target: PathValidationSuccess,
  filters: ScanFilters
): Promise<string[]> {
  if (!target.isDirectory) {
    const extensions = normalizeExtensions(filters.extensions);
    return matchesExtension(target.resolvedPath, extensions) ? [target.resolvedPath] : [];
  }
  return findFiles({
    cwd: target.resolvedPath,
    allowedRoot: target.allowedRoot,
    includeHidden: filters.include_hidden,
    ignorePatterns: filters.ignore_patterns,
    extensions: filters.extensions,
    maxDepth: filters.max_depth,
  });
}
