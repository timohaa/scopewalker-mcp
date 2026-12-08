import type { FileDocumentation, UndocumentedItem } from "../types/index.js";
import type { DocSymbol } from "./documentationCoverageAnalysis.js";

/** Coverage totals after C/C++ declarations are joined with their definitions. */
export interface CoverageTally {
  byFile: FileDocumentation[];
  undocumentedItems: UndocumentedItem[];
  totalDocumented: number;
  totalUndocumented: number;
}

/** How a symbol is counted, if it is counted at all. */
interface Counted {
  documented: boolean;
  lines: number;
}

/** Headers, where a C/C++ declaration is reported in preference to its definition. */
const HEADER_EXTENSION = /\.(?:h|hh|hpp|hxx)$/i;

/** Groups items by a derived key, keeping first-seen order. */
function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Keeps the first copy of each variant, so a function declared twice counts once. */
function distinctVariants(copies: DocSymbol[]): DocSymbol[] {
  return [...groupBy(copies, (symbol) => symbol.variant).values()].flatMap((same) =>
    same.slice(0, 1)
  );
}

/**
 * Keeps one copy of each function in one file. Copies with one signature are
 * one overload: a declaration and its definition (`int size();` in the class,
 * `int A::size()` below it) are one symbol. Two declarations, or two
 * definitions, whose variants differ are separate functions, so the overload
 * counts as many symbols as the larger of the two sets and reports that set.
 * The first copy's set wins a tie. C has no signatures, which pairs every
 * declaration of a name with its definitions. Repeated records contribute one copy.
 */
function distinctOverloads(copies: DocSymbol[]): DocSymbol[] {
  if (copies[0]?.item.type === "class") return copies.slice(0, 1);
  const functions = copies.filter((symbol) => symbol.item.type !== "class");
  const kept = new Set<DocSymbol>();
  for (const overload of groupBy(functions, (symbol) => symbol.signature).values()) {
    const declared = distinctVariants(overload.filter((symbol) => !symbol.definition));
    const defined = distinctVariants(overload.filter((symbol) => symbol.definition));
    const definedFirst = overload[0]?.definition === true;
    const reportsDefined =
      defined.length > declared.length || (defined.length === declared.length && definedFirst);
    for (const symbol of reportsDefined ? defined : declared) kept.add(symbol);
  }
  return copies.filter((symbol) => symbol.item.type === "class" || kept.has(symbol));
}

/**
 * Picks the file whose copies of a symbol are reported: the one with the most
 * overloads (they share a name), preferring a header so the item points at
 * the declaration.
 */
function reportedCopies(group: DocSymbol[]): DocSymbol[] {
  let best: DocSymbol[] = [];
  for (const [path, fileCopies] of groupBy(group, (symbol) => symbol.item.path)) {
    const copies = distinctOverloads(fileCopies);
    const beatsBest =
      copies.length > best.length ||
      (copies.length === best.length &&
        HEADER_EXTENSION.test(path) &&
        !HEADER_EXTENSION.test(best[0]?.item.path ?? ""));
    if (beatsBest) best = copies;
  }
  return best;
}

/** Removes file-local declarations and definitions which inherit their linkage. */
function externallyVisibleFileCopies(file: DocSymbol[]): DocSymbol[] {
  const local = new Set(file.filter((s) => s.visibility === "static").map((s) => s.signature));
  // A member of an anonymous-namespace record may be defined outside the namespace.
  const anonymousMember = file.some(
    (s) => s.visibility === "anonymous" && s.item.type === "method"
  );
  return file.filter((s) => {
    if (s.visibility === "anonymous" || local.has(s.signature)) return false;
    return !(anonymousMember && s.visibility === "external" && s.item.name.includes("::"));
  });
}

/** Resolves member access before overloads share coverage. */
function visibleCopies(copies: DocSymbol[]): DocSymbol[] {
  const candidates = [...groupBy(copies, (symbol) => symbol.item.path).values()].flatMap(
    externallyVisibleFileCopies
  );
  const members = candidates.filter((s) => s.visibility === "visibleMember");
  const privateMembers = candidates.filter((s) => s.visibility === "private");
  if (privateMembers.length === 0) return candidates;
  const visible = new Set(members.map((s) => s.signature));
  const hidden = new Set(privateMembers.map((s) => s.signature));
  return candidates.filter(
    (s) =>
      s.visibility === "visibleMember" ||
      (s.visibility === "external" && visible.has(s.signature) && !hidden.has(s.signature))
  );
}

/**
 * Decides how each C/C++ symbol is counted once its group is merged.
 *
 * A declaration and its definition count once, in one file or across a header
 * and its `.cpp`, and are documented when either has a doc comment. Overloads
 * share a key, so a group counts as many symbols as the file with the most
 * overloads holds, all documented when any copy is. That leans toward missing an
 * undocumented overload, never toward a false report. Only visible copies contribute.
 */
function countMergedSymbols(symbols: DocSymbol[]): Map<DocSymbol, Counted> {
  const counted = new Map<DocSymbol, Counted>();
  const keyed = symbols.filter((symbol) => symbol.key !== null);

  for (const copies of groupBy(keyed, (symbol) => symbol.key ?? "").values()) {
    const group = visibleCopies(copies);
    if (group.length === 0) continue;
    const documented = group.some((symbol) => symbol.documented);
    const lines = Math.max(...group.map((symbol) => symbol.item.lines ?? 1));
    for (const symbol of reportedCopies(group)) counted.set(symbol, { documented, lines });
  }
  return counted;
}

/** Adds one counted symbol to its file's tally. */
function addToFile(files: Map<string, FileDocumentation>, path: string, documented: boolean): void {
  const file = files.get(path) ?? { path, documented: 0, undocumented: 0, percentage: 0 };
  if (documented) file.documented++;
  else file.undocumented++;
  files.set(path, file);
}

/**
 * Counts symbols from every analyzed file, in scan order.
 * `min_lines` applies after merging, so a one-line header declaration does not
 * drop out while its longer definition stays in.
 */
export function tallyCoverage(symbols: DocSymbol[], minLines: number): CoverageTally {
  const merged = countMergedSymbols(symbols);
  const files = new Map<string, FileDocumentation>();
  const undocumentedItems: UndocumentedItem[] = [];
  let totalDocumented = 0;
  let totalUndocumented = 0;

  for (const symbol of symbols) {
    const counted =
      symbol.key === null
        ? { documented: symbol.documented, lines: symbol.item.lines ?? 1 }
        : merged.get(symbol);
    if (counted === undefined || counted.lines < minLines) continue;

    addToFile(files, symbol.item.path, counted.documented);
    if (counted.documented) {
      totalDocumented++;
    } else {
      totalUndocumented++;
      undocumentedItems.push({ ...symbol.item, lines: counted.lines });
    }
  }

  const byFile = [...files.values()].map((file) => ({
    ...file,
    percentage: Math.round((file.documented / (file.documented + file.undocumented)) * 1000) / 10,
  }));

  return { byFile, undocumentedItems, totalDocumented, totalUndocumented };
}
