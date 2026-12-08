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
  parameter_pack_expansion: "pattern", // C++ `g(rest...)`
};
// TypeScript wrappers that change the static type and leave the value alone.
const typeWrappers = ["non_null_expression", "as_expression", "satisfies_expression"];
// `<T>x` puts the type first. TSX reads the same text as JSX, so it has no such node.
const prefixTypeWrappers = ["type_assertion"];
// Scopes whose bodies cannot read the locals of the function around them.
const closedScopes: Partial<Record<SupportedLanguage, string[]>> = {
  rust: ["function_item", "impl_item"],
  ruby: ["method", "singleton_method", "class", "module"],
  c: ["field_declaration_list"],
  cpp: ["field_declaration_list"],
};
// C/C++ nodes whose parameter list sits inside a declarator instead of a field.
const declaratorFunctions = ["function_definition", "lambda_expression"];

/** Ruby represents argument-free member access as a call with a receiver. */
function rubyAccessor(n: Node): boolean {
  return n.type === "call" && !n.childForFieldName("arguments") && !n.childForFieldName("block");
}

/** Reads the operand of `&x`, in the node shape C, C++, Go or Rust gives it. */
function addressOperand(n: Node): Node | null {
  if (n.childForFieldName("operator")?.text !== "&") return null;
  return n.childForFieldName(n.type === "pointer_expression" ? "argument" : "operand");
}

/** Reads the receiver of a Ruby accessor call or the local a `x:` shorthand pair passes. */
function rubyValue(n: Node): Node | null | undefined {
  if (rubyAccessor(n)) return n.childForFieldName("receiver");
  // Ruby 3.1 `g(x:)` passes the local named by the key.
  if (n.type === "pair" && !n.childForFieldName("value")) return n.childForFieldName("key");
  return undefined;
}

/** Reads only the receiver, operand or value represented by this expression. */
function forwardedValue(n: Node, language: SupportedLanguage): Node | null {
  if (n.type === "field_expression")
    return n.childForFieldName(language === "rust" ? "value" : "argument");
  const ruby = language === "ruby" ? rubyValue(n) : undefined;
  if (ruby !== undefined) return ruby;
  if (["pointer_expression", "unary_expression"].includes(n.type)) return addressOperand(n);
  if (typeWrappers.includes(n.type)) return n.firstNamedChild;
  if (prefixTypeWrappers.includes(n.type)) return n.lastNamedChild;
  const field = memberFields[n.type];
  return field !== undefined ? n.childForFieldName(field) : null;
}

// hash_key_symbol arrives here only as the key of a Ruby `x:` shorthand pair.
const valueNames = ["identifier", "shorthand_property_identifier", "hash_key_symbol"];

/** Collects value references starting only at argument and JSX attribute positions. */
function references(value: Node, language: SupportedLanguage): Node[] {
  const found: Node[] = [];
  const pending = [value];
  while (pending.length) {
    const n = pending.pop();
    if (!n) break;
    if (valueNames.includes(n.type)) found.push(n);
    else if (
      [
        "object",
        "array",
        "spread_element",
        "parenthesized_expression",
        "variadic_argument",
        "list_splat",
        "dictionary_splat",
        "splat_argument",
        "hash_splat_argument",
        "block_argument",
      ].includes(n.type)
    ) {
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
  // Ruby `yield(x)` hands x to the caller's block.
  if (n.type === "argument_list" && n.parent?.type === "yield") return n.namedChildren;
  if (n.type !== "jsx_expression") return [];
  if (n.parent?.type === "jsx_attribute") return n.namedChildren;
  if (["jsx_opening_element", "jsx_self_closing_element"].includes(n.parent?.type ?? ""))
    return n.namedChildren.filter((c) => c.type === "spread_element");
  return [];
}

/** Reads every Python parameter binding, including receivers and variadic parameters omitted from metrics. */
function pythonBinds(node: Node, use: Node): boolean {
  const body = node.childForFieldName("body");
  if (!body || use.startIndex < body.startIndex) return false;
  const parameters = node.childForFieldName("parameters")?.namedChildren ?? [];
  return parameters.some((param) => {
    const binding =
      param.childForFieldName("name") ??
      (param.type === "typed_parameter" ? param.firstNamedChild : param);
    const id = binding?.type.endsWith("splat_pattern") === true ? binding.firstNamedChild : binding;
    return id?.type === "identifier" && id.text === use.text;
  });
}

/** Checks nested parameter bindings between the use and its enclosing function. */
function captures(use: Node, owner: Node, language: SupportedLanguage): boolean {
  for (let n = use.parent; n && n.id !== owner.id; n = n.parent) {
    if (closedScopes[language]?.includes(n.type) === true) return false;
    const binds =
      n.childForFieldName("parameters") !== null || declaratorFunctions.includes(n.type);
    if (!binds) continue;
    if (
      language === "python"
        ? pythonBinds(n, use)
        : extractParameterNames(n, language).includes(use.text)
    )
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
