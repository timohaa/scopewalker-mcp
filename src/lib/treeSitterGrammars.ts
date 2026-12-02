import type Parser from "tree-sitter";
import type { SupportedLanguage } from "../types/index.js";

export type GrammarId = SupportedLanguage | "tsx";

/** Maps parser dialects to their analysis language. */
export function analysisLanguage(grammar: GrammarId): SupportedLanguage {
  return grammar === "tsx" ? "typescript" : grammar;
}

const grammarCache = new Map<GrammarId, Parser.Language>();

type GrammarLoader = () => Promise<Parser.Language | undefined>;

const grammarLoaders: Record<GrammarId, GrammarLoader> = {
  typescript: async () => {
    const mod = await import("tree-sitter-typescript");
    return mod.default.typescript;
  },
  tsx: async () => {
    const mod = await import("tree-sitter-typescript");
    return mod.default.tsx;
  },
  javascript: async () => {
    const mod = await import("tree-sitter-javascript");
    return mod.default;
  },
  python: async () => {
    const mod = await import("tree-sitter-python");
    return mod.default;
  },
  go: async () => {
    const mod = await import("tree-sitter-go");
    return mod.default;
  },
  rust: async () => {
    const mod = await import("tree-sitter-rust");
    return mod.default;
  },
  java: async () => {
    const mod = await import("tree-sitter-java");
    return mod.default;
  },
  c: async () => {
    const mod = await import("tree-sitter-c");
    return mod.default;
  },
  cpp: async () => {
    const mod = await import("tree-sitter-cpp");
    return mod.default;
  },
  ruby: async () => {
    const mod = await import("tree-sitter-ruby");
    return mod.default;
  },
};

/** Lazily loads and caches tree-sitter grammar for a language. */
export async function loadGrammar(language: GrammarId): Promise<Parser.Language | null> {
  const cached = grammarCache.get(language);
  if (cached) return cached;

  const loader = grammarLoaders[language];

  try {
    const grammar = await loader();
    if (grammar) {
      grammarCache.set(language, grammar);
      return grammar;
    }
    return null;
  } catch (err) {
    console.error(`Failed to load grammar for ${language}:`, err);
    return null;
  }
}
