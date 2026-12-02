import type Parser from "tree-sitter";
import { walkSubtree } from "../lib/astWalker.js";
import { declaratorChain } from "../lib/functionNames.js";
import type { SupportedLanguage } from "../types/index.js";
type Node = Parser.SyntaxNode;
interface Binding {
  name: string;
  scope: Node;
  from: number;
}

/** Finds the block or function that owns a new local binding. */
function enclosing(node: Node, types: readonly string[]): Node | null {
  for (let n = node.parent; n; n = n.parent) if (types.includes(n.type)) return n;
  return null;
}

/** Reads the name a C/C++ declarator declares, looking through an initializer. */
function declaredCName(d: Node): Node[] {
  const declarator = d.type === "init_declarator" ? (d.childForFieldName("declarator") ?? d) : d;
  const name = declaratorChain(declarator).at(-1);
  return name ? [name] : [];
}

/** Reads identifiers on the declaration side of a local binding. */
function localNames(node: Node): Node[] {
  switch (node.type) {
    case "let_declaration":
      return node.childrenForFieldName("pattern");
    case "short_var_declaration":
      return node.childForFieldName("left")?.namedChildren ?? [];
    case "var_spec":
    case "const_spec":
      return node.childrenForFieldName("name");
    case "assignment":
      return node.childrenForFieldName("left");
    case "declaration":
      return node.childrenForFieldName("declarator").flatMap(declaredCName);
    default:
      return [];
  }
}

/** Locates the new binding's scope, excluding redeclarations of a parameter. */
function shadowScope(n: Node, body: Node, language: SupportedLanguage): Node | null {
  const scope = enclosing(
    n,
    language === "python"
      ? ["function_definition", "lambda"]
      : ["block", "compound_statement", "for_statement", "if_statement"]
  );
  if (!scope || (language === "python" && scope.id === body.parent?.id)) return null;
  if (language === "go" && scope.id === body.id) return null;
  return scope;
}

/** Indexes block locals and Python function locals with their visibility start. */
export function localBindings(body: Node, language: SupportedLanguage): Binding[] {
  const result: Binding[] = [];
  walkSubtree(body, (n) => {
    if (n.type === "assignment" && language !== "python") return true;
    const names = localNames(n).filter((id) => id.type === "identifier");
    if (!names.length) return true;
    const scope = shadowScope(n, body, language);
    if (!scope) return true;
    for (const id of names)
      result.push({
        name: id.text,
        scope,
        from: language === "python" ? scope.startIndex : n.endIndex,
      });
    return true;
  });
  return result;
}

/** Tests whether a reference falls inside a same-named local's lifetime. */
export function isHidden(use: Node, bindings: Binding[]): boolean {
  return bindings.some(
    (b) =>
      b.name === use.text &&
      use.startIndex >= b.from &&
      use.endIndex <= b.scope.endIndex &&
      use.startIndex >= b.scope.startIndex
  );
}
