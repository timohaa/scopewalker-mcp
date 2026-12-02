import { basename } from "node:path";

/** Normalizes dotted or bare suffixes accepted by the extensions input. */
export function normalizeExtensions(extensions?: string[]): string[] {
  return (extensions ?? []).map((ext) => ext.replace(/^\./, "").toLowerCase());
}

/** Matches the final suffix, including dotfiles when hidden files are enabled. */
export function matchesExtension(path: string, extensions: string[]): boolean {
  const name = basename(path).toLowerCase();
  const dot = name.lastIndexOf(".");
  return extensions.length === 0 || (dot >= 0 && extensions.includes(name.slice(dot + 1)));
}
