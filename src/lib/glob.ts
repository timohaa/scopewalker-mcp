import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import fg from "fast-glob";
import ignore from "ignore";
import { matchesExtension, normalizeExtensions } from "./extensions.js";

/** Common directories and files that should be excluded by default (build artifacts, caches, lock files, etc.) */
export const DEFAULT_IGNORE_PATTERNS: readonly string[] = [
  // Dependencies and build artifacts
  "**/node_modules/**",
  "**/.git/**",
  "**/coverage/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/.nuxt/**",
  "**/.output/**",
  "**/.cache/**",
  "**/.parcel-cache/**",
  "**/.turbo/**",
  "**/out/**",
  "**/__pycache__/**",
  "**/.pytest_cache/**",
  "**/target/**",
  "**/vendor/**",
  // Lock files (generated, not useful to analyze)
  "**/package-lock.json",
  "**/yarn.lock",
  "**/pnpm-lock.yaml",
  "**/bun.lockb",
  "**/Cargo.lock",
  "**/Gemfile.lock",
  "**/poetry.lock",
  "**/composer.lock",
  "**/go.sum",
];

export interface GlobOptions {
  cwd: string;
  allowedRoot?: string;
  includeHidden?: boolean | undefined;
  ignorePatterns?: string[] | undefined;
  extensions?: string[] | undefined;
  maxDepth?: number | undefined;
}

/** Accepts the same literal suffix tokens as the tool schema. */
const EXTENSION_PATTERN = /^[A-Za-z0-9_+-]+$/;

interface Rules {
  directory: string;
  matcher: ReturnType<typeof ignore>;
}

/** Reads regular ignore files without following a symlink. */
async function readRules(directory: string): Promise<Rules> {
  const matcher = ignore({ ignorecase: false });
  try {
    const handle = await open(
      join(directory, ".gitignore"),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    try {
      if ((await handle.stat()).isFile()) matcher.add(await handle.readFile("utf8"));
    } finally {
      await handle.close();
    }
  } catch {
    // Missing or unreadable ignore files contribute no rules.
  }
  return { directory, matcher };
}

/** Finds the closest repository marker within the validated root. */
async function repositoryRoot(cwd: string, boundary: string): Promise<string> {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const marker = await lstat(join(dir, ".git")).catch(() => undefined);
    if (marker !== undefined && (marker.isDirectory() || marker.isFile())) return dir;
    if (dir === boundary || dir === dirname(dir)) return cwd;
  }
}

/** Resolves the last matching rule, relative to each ignore file's directory. */
function excluded(path: string, directory: boolean, rules: Rules[]): boolean {
  for (const { directory: base, matcher } of rules.toReversed()) {
    const result = matcher.test(relative(base, path).split(sep).join("/") + (directory ? "/" : ""));
    if (result.ignored || result.unignored) return result.ignored;
  }
  return false;
}

/** Carries a permitted directory into lower-priority matchers that would otherwise prune it. */
function enterDirectory(path: string, rules: Rules[]): Rules[] {
  return rules.map((rule) => {
    const dir = relative(rule.directory, path).split(sep).join("/") + "/";
    if (!rule.matcher.ignores(dir)) return rule;
    const literal = dir.replace(/[\\*?[\]]/g, "\\$&");
    return {
      directory: rule.directory,
      matcher: ignore({ ignorecase: false })
        .add(rule.matcher)
        .add("!/" + literal),
    };
  });
}

const defaultPatterns = DEFAULT_IGNORE_PATTERNS.map((pattern) => pattern.replace(/\/\*\*$/, "/"));

/** Loads ancestors in precedence order, stopping when an enclosing directory is ignored. */
async function ancestorRules(cwd: string, boundary: string): Promise<Rules[] | null> {
  const root = await repositoryRoot(cwd, boundary);
  let inherited: Rules[] = [];
  let ancestor = root;
  for (const part of relative(root, cwd).split(sep).filter(Boolean)) {
    inherited.push(await readRules(ancestor));
    ancestor = join(ancestor, part);
    if (excluded(ancestor, true, inherited)) return null;
    inherited = enterDirectory(ancestor, inherited);
  }
  return inherited;
}

/** Settings shared by every directory visited during one discovery. */
interface Walk {
  cwd: string;
  maxDepth: number;
  includeHidden: boolean;
  defaults: ReturnType<typeof ignore>;
  user: Rules;
  extensions: string[];
  files: string[];
}

/** Reads each reachable directory once and passes its rules to its children. */
async function visit(walk: Walk, dir: string, parents: Rules[], depth: number): Promise<void> {
  const rules = [...parents, await readRules(dir)];
  const effective = [...rules, walk.user];
  const entries = await fg("*", {
    cwd: dir,
    deep: 1,
    onlyFiles: false,
    objectMode: true,
    dot: walk.includeHidden,
    followSymbolicLinks: false,
    // An unreadable directory contributes no files instead of failing the scan.
    suppressErrors: true,
  });
  for (const { dirent: entry } of entries) {
    const path = join(dir, entry.name);
    const name = relative(walk.cwd, path).split(sep).join("/");
    const directory = entry.isDirectory();
    if (
      walk.defaults.ignores(name + (directory ? "/" : "")) ||
      excluded(path, directory, effective)
    )
      continue;
    if (directory && depth < walk.maxDepth) {
      await visit(walk, path, enterDirectory(path, rules), depth + 1);
    }
    if (entry.isFile() && matchesExtension(entry.name, walk.extensions)) walk.files.push(name);
  }
}

/** Discovers files in scope, pruning excluded directories before loading their rules. */
export async function findFiles(options: GlobOptions): Promise<string[]> {
  const { cwd, maxDepth = Infinity, includeHidden = false } = options;
  const inherited = await ancestorRules(cwd, options.allowedRoot ?? cwd);
  const extensions = normalizeExtensions(options.extensions);
  const accepted = extensions.filter((ext) => EXTENSION_PATTERN.test(ext));
  // An empty filter means "every file", so a list with no usable entry must not reach it.
  if (inherited === null || (extensions.length > 0 && accepted.length === 0)) return [];
  const walk: Walk = {
    cwd,
    maxDepth,
    includeHidden,
    defaults: ignore({ ignorecase: false }).add(defaultPatterns),
    user: {
      directory: cwd,
      matcher: ignore({ ignorecase: false }).add(options.ignorePatterns ?? []),
    },
    extensions: accepted,
    files: [],
  };
  await visit(walk, cwd, inherited, 1);
  return walk.files.sort();
}
