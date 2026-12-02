import type Parser from "tree-sitter";
import { enclosing, type BindingSite } from "./propDrillingBindingSites.js";

type Node = Parser.SyntaxNode;

const PYTHON_SCOPES = ["function_definition", "lambda", "class_definition"];
const COMPREHENSIONS = [
  "list_comprehension",
  "set_comprehension",
  "dictionary_comprehension",
  "generator_expression",
];
const TARGET_GROUPS = [
  "pattern_list",
  "tuple_pattern",
  "list_pattern",
  "list_splat_pattern",
  "as_pattern_target",
];

/** Finds the function, lambda or class whose namespace a Python name lives in. */
export function pythonScope(node: Node): Node | null {
  return enclosing(node, PYTHON_SCOPES);
}

/** Reads the plain names an assignment target binds, skipping attributes and subscripts. */
function targetNames(target: Node): Node[] {
  if (target.type === "identifier") return [target];
  return TARGET_GROUPS.includes(target.type) ? target.namedChildren.flatMap(targetNames) : [];
}

/** Reads the name an import clause binds: its alias, or the first dotted segment. */
function importedName(clause: Node): Node[] {
  const bound = clause.childForFieldName("alias") ?? clause.namedChildren[0] ?? clause;
  return bound.type === "identifier" ? [bound] : importedName(bound);
}

/** Reads the name a node inside a `case` pattern captures, if it captures one. */
function capturedName(n: Node): Node[] {
  // A lone name captures; `a.b` and the class in `K(...)` are looked up instead.
  if (n.type === "dotted_name")
    return n.namedChildCount === 1 && n.parent?.type !== "class_pattern" ? n.namedChildren : [];
  // `*rest`, `**rest` and `... as name` hold the name as a direct child.
  return ["splat_pattern", "as_pattern"].includes(n.type) ? n.children : [];
}

/** Reads every name the pattern of a `case` clause captures, leaving out its guard and body. */
function caseCaptures(clause: Node): Node[] {
  return clause.namedChildren
    .filter((child) => child.type === "case_pattern")
    .flatMap((pattern) => pattern.descendantsOfType(["dotted_name", "splat_pattern", "as_pattern"]))
    .flatMap(capturedName);
}

type NameReader = (node: Node) => Node[];

/** Builds a reader for the names bound by the targets in one field of a statement. */
function fieldTargets(field: string): NameReader {
  return (n) => n.childrenForFieldName(field).flatMap(targetNames);
}

/** Reads every name an import statement binds. */
function importedNames(n: Node): Node[] {
  return n.childrenForFieldName("name").flatMap(importedName);
}

// Statements that make a name local to the whole enclosing function or class.
const NAME_READERS: Record<string, NameReader> = {
  assignment: fieldTargets("left"),
  augmented_assignment: fieldTargets("left"),
  named_expression: fieldTargets("name"),
  for_statement: fieldTargets("left"),
  as_pattern: fieldTargets("alias"),
  case_clause: caseCaptures,
  function_definition: fieldTargets("name"),
  class_definition: fieldTargets("name"),
  import_statement: importedNames,
  import_from_statement: importedNames,
  // A global declaration points the name at the module, away from the parameter.
  global_statement: (n) => n.namedChildren,
};

/**
 * Scopes a rebinding inside the parameter's own function. A plain assignment
 * keeps the parameter's identity, so it hides nothing. A loop, `with` or
 * `except` target holds an unrelated value for the length of its statement,
 * and a `case` capture does so for the length of its clause.
 */
function ownFunctionSite(n: Node, names: Node[]): BindingSite | null {
  if (n.type === "for_statement")
    return { names, scope: n, from: n.childForFieldName("body")?.startIndex };
  if (n.type === "case_clause") return { names, scope: n, from: n.startIndex };
  if (n.type !== "as_pattern") return null;
  return { names, scope: enclosing(n, ["with_statement", "except_clause"]) };
}

/** Locates a Python binding and the stretch of source where it hides a parameter. */
export function pythonBindingSite(n: Node, owner: Node | null): BindingSite | null {
  if (n.type === "for_in_clause") {
    const scope = enclosing(n, COMPREHENSIONS);
    return { names: fieldTargets("left")(n), scope, from: scope?.startIndex };
  }
  const names = NAME_READERS[n.type]?.(n) ?? [];
  if (!names.length) return null;
  const scope = pythonScope(n);
  if (scope && scope.id === owner?.id) return ownFunctionSite(n, names);
  return { names, scope, from: scope?.startIndex };
}

/** Lists the names a function hands back to an enclosing function with `nonlocal`. */
export function nonlocalNames(n: Node): Node[] {
  return n.type === "nonlocal_statement" ? n.namedChildren : [];
}
