import type Parser from "tree-sitter";
import { boundNames } from "../lib/boundNames.js";
import { declaratorChain } from "../lib/functionNames.js";
import { findParameterList, pythonArguments } from "../lib/parameterList.js";
import type { SupportedLanguage } from "../types/index.js";

/**
 * Extracts parameter names from a function node.
 * Handles typed params, destructured params, rest params across languages.
 */
export function extractParameterNames(
  funcNode: Parser.SyntaxNode,
  language: SupportedLanguage
): string[] {
  const paramListNode = findParameterList(funcNode) ?? lambdaParameterList(funcNode);
  if (["typescript", "javascript"].includes(language)) {
    const params = paramListNode?.namedChildren ?? [funcNode.childForFieldName("parameter")];
    return params.flatMap((p) =>
      boundNames(p?.childForFieldName("pattern") ?? p).map((n) => n.text)
    );
  }
  if (paramListNode === null) return [];

  if (paramListNode.type === "identifier") return [paramListNode.text];
  const names: string[] = [];
  const children =
    language === "python"
      ? pythonArguments(paramListNode.namedChildren.filter((node) => !node.isExtra))
      : paramListNode.namedChildren;
  for (const child of children) pushParameterName(child, names, language);
  return language === "go" ? names.filter((name) => name !== "_") : names;
}

/** Locates a C++ lambda's parameters, which hang off an abstract declarator without a name. */
function lambdaParameterList(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  if (node.type !== "lambda_expression") return null;
  return node.childForFieldName("declarator")?.childForFieldName("parameters") ?? null;
}

/** Pushes the name(s) one parameter-list child binds, skipping truncated declarations. */
function pushParameterName(
  child: Parser.SyntaxNode,
  names: string[],
  language: SupportedLanguage
): void {
  if (language === "python") {
    pushPythonParamName(child, names);
  } else if (!isTruncatedByParseError(child)) {
    extractNamesFromParamNode(child, names, language);
  }
}

/**
 * Returns true for a parameter the parser could not finish reading.
 *
 * An unexpanded macro between the type and the name (`float * GGML_RESTRICT s`)
 * ends the declaration at the macro and pushes the real name into an ERROR
 * sibling. The declaration's own declarator then holds the macro, so taking a
 * name from it invents one: GGML_RESTRICT was the second most threaded
 * "parameter" in llama.cpp. The ERROR node still carries the real name, so
 * skipping only the truncated declaration keeps `s` and drops the macro.
 */
function isTruncatedByParseError(node: Parser.SyntaxNode): boolean {
  return node.type !== "ERROR" && node.nextNamedSibling?.type === "ERROR";
}

// Python wrappers that hold the bound name in an identifier child rather than
// being one: `a: int`, `a=1`, `a: int = 1`.
const PYTHON_NAMED_WRAPPERS = ["typed_parameter", "default_parameter", "typed_default_parameter"];

/** Pushes the name a single Python parameter node binds, if it binds one. */
function pushPythonParamName(child: Parser.SyntaxNode, names: string[]): void {
  if (child.type === "identifier") {
    names.push(child.text);
    return;
  }

  if (PYTHON_NAMED_WRAPPERS.includes(child.type)) {
    const id = child.namedChildren.find((c) => c.type === "identifier");
    if (id !== undefined) names.push(id.text);
  }
}

/** Pushes the first identifier child, if there is one. */
function pushFirstIdentifierChild(node: Parser.SyntaxNode, names: string[]): void {
  const id = node.namedChildren.find((child) => child.type === "identifier");
  if (id !== undefined) names.push(id.text);
}

// Rust patterns that hold further patterns. Path, literal and range patterns
// are left out because their identifiers name constants, not new bindings.
const RUST_NESTING_PATTERNS = [
  "tuple_pattern",
  "slice_pattern",
  "reference_pattern",
  "ref_pattern",
  "mut_pattern",
  "captured_pattern",
  "or_pattern",
  "tuple_struct_pattern",
  "struct_pattern",
];

/** Reads the identifiers a Rust pattern binds, skipping the struct or variant it matches. */
export function rustPatternNames(pattern: Parser.SyntaxNode | null): Parser.SyntaxNode[] {
  if (pattern === null) return [];
  if (["identifier", "shorthand_field_identifier"].includes(pattern.type)) return [pattern];
  if (pattern.type === "field_pattern") {
    const renamed = pattern.childForFieldName("pattern");
    return rustPatternNames(renamed ?? pattern.childForFieldName("name"));
  }
  if (!RUST_NESTING_PATTERNS.includes(pattern.type)) return [];
  const matched = pattern.childForFieldName("type");
  return pattern.namedChildren
    .filter((child) => child.id !== matched?.id)
    .flatMap(rustPatternNames);
}

/** Pushes every name a Ruby destructured parameter binds: `def f((a, (b, *c)))`. */
function pushDestructuredNames(node: Parser.SyntaxNode, names: string[]): void {
  for (const child of node.namedChildren) {
    if (child.type === "identifier") names.push(child.text);
    else pushDestructuredNames(child, names);
  }
}

/** Reads the name a C/C++ parameter declarator binds, looking through a pack's `...`. */
function pushCParameterName(node: Parser.SyntaxNode, names: string[]): void {
  const decl = node.childForFieldName("declarator");
  let name = decl && !decl.hasError ? declaratorChain(decl).at(-1) : null;
  if (name?.type === "variadic_declarator") name = name.namedChildren[0];
  if (name?.type === "identifier" && name.text) names.push(name.text);
}

const C_PARAMETER_TYPES = [
  "parameter_declaration",
  "optional_parameter_declaration",
  "variadic_parameter_declaration", // C++ pack: `Ts... rest`
];

/**
 * Per-node-type name extractors, keyed by the grammar node each language emits
 * for a parameter. A table rather than a switch so adding a grammar is one entry
 * and the arms cannot accumulate fallthrough between languages.
 */
const PARAM_NODE_EXTRACTORS: Record<string, (node: Parser.SyntaxNode, names: string[]) => void> = {
  identifier: (node, names) => names.push(node.text),

  // Go: `name Type`, and Go allows multiple names per declaration (`a, b int`)
  parameter_declaration: collectIdentifierChildren,
  // Java: Type name
  formal_parameter: collectIdentifierChildren,
  // Java `Outer Outer.this` names the enclosing instance and binds nothing.
  receiver_parameter: () => undefined,
  // Java varargs: `String... names` nests the name in a variable_declarator.
  spread_parameter: (node, names) => {
    const declared = node.namedChildren.find((child) => child.type === "variable_declarator");
    const name = declared?.childForFieldName("name");
    if (name) names.push(name.text);
  },
  // Rust: pattern: Type
  parameter: (node, names) => {
    for (const id of rustPatternNames(node.childForFieldName("pattern"))) names.push(id.text);
  },
  // Ruby: `def f((a, b), c)`
  destructured_parameter: pushDestructuredNames,
};

/** Pushes the name(s) a single parameter node binds, dispatching on its grammar node type. */
function extractNamesFromParamNode(
  node: Parser.SyntaxNode,
  names: string[],
  language: SupportedLanguage
): void {
  if ((language === "cpp" || language === "c") && C_PARAMETER_TYPES.includes(node.type)) {
    pushCParameterName(node, names);
    return;
  }
  if (language === "rust" && node.type !== "parameter") {
    // Closures list bare patterns: `|(a, b)| ...`.
    for (const id of rustPatternNames(node)) names.push(id.text);
    return;
  }
  // Fallback for unlisted node types: any identifier child is the best guess.
  const extract = PARAM_NODE_EXTRACTORS[node.type] ?? pushFirstIdentifierChild;
  extract(node, names);
}

/**
 * Collects the identifier children of a parameter declaration.
 * Handles Go multi-name params (`a, b int` — several identifier children) and
 * Java `Type name`. C/C++ declarations never reach here: their names nest in
 * declarators and are read by extractNamesFromParamNode.
 */
function collectIdentifierChildren(node: Parser.SyntaxNode, names: string[]): void {
  for (const child of node.namedChildren) {
    if (child.type === "identifier") names.push(child.text);
  }
}
