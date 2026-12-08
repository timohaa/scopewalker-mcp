import type Parser from "tree-sitter";
import { declaratorChain } from "../lib/functionNames.js";
import { rustPatternNames } from "./propDrillingParamNames.js";

type Node = Parser.SyntaxNode;

/**
 * A place that introduces local names. The names hide a same-named parameter
 * from `from` (default: the end of the declaring node) to the end of `scope`,
 * or to `to` when the names end before the scope does.
 */
export interface BindingSite {
  names: Node[];
  /** Subexpression evaluated in the enclosing scope, such as a comprehension’s first iterable. */
  except?: Node | null | undefined;
  scope: Node | null;
  from?: number | undefined;
  to?: number | undefined;
}

type SiteReader = (node: Node) => BindingSite;

/** Finds the nearest ancestor of one of the given types. */
export function enclosing(node: Node, types: readonly string[]): Node | null {
  for (let n = node.parent; n; n = n.parent) if (types.includes(n.type)) return n;
  return null;
}

/** Scopes a loop variable to the loop body, leaving the iterated expression outside. */
function loopSite(loop: Node, names: Node[]): BindingSite {
  return { names, scope: loop, from: loop.childForFieldName("body")?.startIndex };
}

const RUST_BLOCKS = ["block"];
const RUST_CONDITIONALS = ["if_expression", "while_expression", "match_arm"];

/** Scopes `if let` and `while let` names to the guarded block, excluding any `else`. */
function rustLetCondition(n: Node): BindingSite {
  const scope = enclosing(n, RUST_CONDITIONALS);
  const guarded = scope?.childForFieldName("consequence") ?? scope?.childForFieldName("body");
  return {
    names: rustPatternNames(n.childForFieldName("pattern")),
    scope,
    to: guarded?.endIndex,
  };
}

/** Rust items bind throughout their enclosing block, including before the declaration. */
function rustItemSite(n: Node): BindingSite {
  const scope = enclosing(n, RUST_BLOCKS);
  return { names: n.childrenForFieldName("name"), scope, from: scope?.startIndex };
}

const RUST_SITES: Record<string, SiteReader> = {
  function_item: rustItemSite,
  static_item: rustItemSite,
  const_item: rustItemSite,
  let_declaration: (n) => ({
    names: rustPatternNames(n.childForFieldName("pattern")),
    scope: enclosing(n, RUST_BLOCKS),
  }),
  for_expression: (n) => loopSite(n, rustPatternNames(n.childForFieldName("pattern"))),
  let_condition: rustLetCondition,
  // The arm's pattern is the first child of match_pattern; its guard is not a pattern.
  match_arm: (n) => ({
    names: rustPatternNames(n.childForFieldName("pattern")?.namedChildren[0] ?? null),
    scope: n,
    from: n.startIndex,
  }),
};

// Go gives every clause of a switch or select its own implicit block.
const GO_SCOPES = [
  "block",
  "for_statement",
  "if_statement",
  "expression_switch_statement",
  "type_switch_statement",
  "expression_case",
  "default_case",
  "type_case",
  "communication_case",
];

/** Reads the left side of a Go clause, which declares names only when it uses `:=`. */
function goDefinedNames(n: Node): Node[] {
  if (!n.children.some((child) => child.type === ":=")) return [];
  return n.childForFieldName("left")?.namedChildren ?? [];
}

const GO_SITES: Record<string, SiteReader> = {
  short_var_declaration: (n) => ({
    names: n.childForFieldName("left")?.namedChildren ?? [],
    scope: enclosing(n, GO_SCOPES),
  }),
  var_spec: (n) => ({ names: n.childrenForFieldName("name"), scope: enclosing(n, GO_SCOPES) }),
  const_spec: (n) => ({ names: n.childrenForFieldName("name"), scope: enclosing(n, GO_SCOPES) }),
  range_clause: (n) => ({ names: goDefinedNames(n), scope: enclosing(n, ["for_statement"]) }),
  receive_statement: (n) => ({
    names: goDefinedNames(n),
    scope: enclosing(n, ["communication_case"]),
  }),
  type_switch_statement: (n) => {
    const alias = n.childForFieldName("alias");
    return {
      names: alias?.namedChildren ?? [],
      scope: n,
      from: n.childForFieldName("value")?.endIndex,
    };
  },
};

const C_SCOPES = [
  "for_range_loop",
  "compound_statement",
  "for_statement",
  "if_statement",
  "while_statement",
  "switch_statement",
];

/** Reads the names a C/C++ declarator declares, including C++ structured bindings. */
function declaredCNames(d: Node): Node[] {
  const declarator = d.type === "init_declarator" ? (d.childForFieldName("declarator") ?? d) : d;
  const [structured] = declarator.descendantsOfType("structured_binding_declarator");
  if (structured) return structured.namedChildren;
  const name = declaratorChain(declarator).at(-1);
  return name ? [name] : [];
}

const C_SITES: Record<string, SiteReader> = {
  declaration: (n) => ({
    names: n.childrenForFieldName("declarator").flatMap(declaredCNames),
    scope: enclosing(n, C_SCOPES),
  }),
  for_range_loop: (n) => loopSite(n, n.childrenForFieldName("declarator").flatMap(declaredCNames)),
  // `[x = init]` declares a new x for the lambda body.
  lambda_capture_initializer: (n) => {
    const body = enclosing(n, ["lambda_expression"])?.childForFieldName("body") ?? null;
    return { names: n.childrenForFieldName("left"), scope: body, from: body?.startIndex };
  },
};

const JAVA_SCOPES = [
  "block",
  "constructor_body",
  "for_statement",
  "switch_block_statement_group",
  "switch_rule",
];

/** Reads the names declared by a Java local variable or field declaration. */
function javaDeclaredNames(n: Node): Node[] {
  return n.childrenForFieldName("declarator").flatMap((d) => d.childrenForFieldName("name"));
}

/** Tests whether exiting the true branch leaves only paths matching a negated pattern. */
function exitsBranch(n: Node | null): boolean {
  if (n?.type === "block") return exitsBranch(n.lastNamedChild);
  return (
    n !== null &&
    ["return_statement", "throw_statement", "continue_statement", "break_statement"].includes(
      n.type
    )
  );
}

/** Scopes a Java pattern to its switch arm or to paths where its if-condition matched. */
function javaPatternSite(n: Node, names: Node[]): BindingSite {
  const scope = enclosing(n, [
    "switch_rule",
    "switch_block_statement_group",
    "if_statement",
    "block",
  ]);
  if (scope?.type !== "if_statement") return { names, scope };
  let negated = false;
  for (let p = n.parent; p && p.id !== scope.id; p = p.parent) {
    if (p.type === "unary_expression" && p.childForFieldName("operator")?.text === "!")
      negated = !negated;
  }
  const then = scope.childForFieldName("consequence");
  if (!negated) return { names, scope, to: then?.endIndex };
  const after = exitsBranch(then)
    ? enclosing(scope, JAVA_SCOPES)
    : scope.childForFieldName("alternative");
  return { names, scope: after, from: then?.endIndex };
}

// Java rejects a local that shadows a parameter of the same method, so these
// sites matter inside local and anonymous classes, where shadowing is legal.
const JAVA_SITES: Record<string, SiteReader> = {
  local_variable_declaration: (n) => ({
    names: javaDeclaredNames(n),
    scope: enclosing(n, JAVA_SCOPES),
  }),
  field_declaration: (n) => {
    const scope = enclosing(n, ["class_body"]);
    return { names: javaDeclaredNames(n), scope, from: scope?.startIndex };
  },
  catch_formal_parameter: (n) => ({
    names: n.childrenForFieldName("name"),
    scope: enclosing(n, ["catch_clause"]),
  }),
  resource: (n) => {
    const scope = enclosing(n, ["try_with_resources_statement"]);
    return {
      names: n.childrenForFieldName("name"),
      scope,
      to: scope?.childForFieldName("body")?.endIndex,
    };
  },
  enhanced_for_statement: (n) => loopSite(n, n.childrenForFieldName("name")),
  instanceof_expression: (n) => javaPatternSite(n, n.childrenForFieldName("name")),
  // The variable follows its type; a record pattern's own type name is not a child here.
  type_pattern: (n) => javaPatternSite(n, n.namedChildren.slice(-1)),
  record_pattern_component: (n) => javaPatternSite(n, n.namedChildren.slice(-1)),
};

/** Binding sites of the block-scoped languages, keyed by language and node type. */
export const BLOCK_BINDING_SITES: Partial<Record<string, Record<string, SiteReader>>> = {
  rust: RUST_SITES,
  go: GO_SITES,
  c: C_SITES,
  cpp: C_SITES,
  java: JAVA_SITES,
};
