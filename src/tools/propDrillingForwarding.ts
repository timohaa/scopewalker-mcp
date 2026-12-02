import type Parser from "tree-sitter";
import { walkSubtree } from "../lib/astWalker.js";
import type { SupportedLanguage } from "../types/index.js";
import { scriptResolver } from "./codeInventoryScriptScope.js";
import { localBindings, isHidden } from "./propDrillingLocalBindings.js";
import { extractParameterNames } from "./propDrillingParamNames.js";

type Node = Parser.SyntaxNode;
const memberFields: Record<string, string> = {
  member_expression: "object",
  attribute: "object",
  selector_expression: "operand",
  field_access: "object",
  reference_expression: "value",
  keyword_argument: "value",
  pair: "value",
};

/** Ruby represents argument-free member access as a call with a receiver. */
function rubyAccessor(n: Node): boolean {
  return n.type === "call" && !n.childForFieldName("arguments") && !n.childForFieldName("block");
}

/** Reads only the receiver, operand or value represented by this expression. */
function forwardedValue(n: Node, language: SupportedLanguage): Node | null {
  if (n.type === "field_expression")
    return n.childForFieldName(language === "rust" ? "value" : "argument");
  if (language === "ruby" && rubyAccessor(n)) return n.childForFieldName("receiver");
  if (
    ["pointer_expression", "unary_expression"].includes(n.type) &&
    n.childForFieldName("operator")?.text === "&"
  )
    return n.childForFieldName(n.type === "pointer_expression" ? "argument" : "operand");
  const field = memberFields[n.type];
  return field !== undefined ? n.childForFieldName(field) : null;
}

/** Collects value references starting only at argument and JSX attribute positions. */
function references(value: Node, language: SupportedLanguage): Node[] {
  const found: Node[] = [];
  const pending = [value];
  while (pending.length) {
    const n = pending.pop();
    if (!n) break;
    if (["identifier", "shorthand_property_identifier"].includes(n.type)) found.push(n);
    else if (["object", "array", "spread_element", "parenthesized_expression"].includes(n.type)) {
      pending.push(
        ...n.namedChildren.filter((c) => n.type !== "array" || c.type === "spread_element")
      );
    } else {
      const inner = forwardedValue(n, language);
      if (inner) pending.push(inner);
    }
  }
  return found;
}

/** Selects expressions supplied directly to a call or JSX attribute. */
function argumentValues(n: Node): Node[] {
  if (
    ["arguments", "argument_list"].includes(n.type) &&
    n.parent?.childForFieldName("arguments")?.id === n.id
  )
    return n.namedChildren;
  if (n.type !== "jsx_expression") return [];
  if (n.parent?.type === "jsx_attribute") return n.namedChildren;
  if (["jsx_opening_element", "jsx_self_closing_element"].includes(n.parent?.type ?? ""))
    return n.namedChildren.filter((c) => c.type === "spread_element");
  return [];
}

/** Checks nested parameter bindings between the use and its enclosing function. */
function captures(use: Node, owner: Node, language: SupportedLanguage): boolean {
  for (let n = use.parent; n && n.id !== owner.id; n = n.parent) {
    if (language === "ruby" && ["method", "singleton_method", "class", "module"].includes(n.type))
      return false;
    if (n.childForFieldName("parameters") && extractParameterNames(n, language).includes(use.text))
      return false;
  }
  return true;
}

/** Resolves candidate references against the parameter's declaring function. */
function ownsReference(
  funcNode: Node,
  body: Node,
  language: SupportedLanguage,
  resolve?: ReturnType<typeof scriptResolver>
): (ref: Node) => boolean {
  const resolver =
    resolve ??
    (["typescript", "javascript"].includes(language) ? scriptResolver(funcNode) : undefined);
  if (resolver) return (ref) => resolver(ref, ref.text)?.id === funcNode.id;
  const locals = localBindings(body, language);
  return (ref) => !isHidden(ref, locals) && captures(ref, funcNode, language);
}

/** Reports each received parameter supplied to a call or JSX attribute once. */
export function detectForwardedParameters(
  funcNode: Node,
  paramNames: string[],
  language: SupportedLanguage,
  resolve?: ReturnType<typeof scriptResolver>
): string[] {
  const body = funcNode.childForFieldName("body");
  if (!body || !paramNames.length) return [];
  const owns = ownsReference(funcNode, body, language, resolve);
  const tracked = new Set(paramNames),
    forwarded = new Set<string>();
  walkSubtree(body, (n) => {
    for (const value of argumentValues(n)) {
      for (const ref of references(value, language)) {
        if (tracked.has(ref.text) && owns(ref)) forwarded.add(ref.text);
      }
    }
    return true;
  });
  return [...forwarded];
}
