import type Parser from "tree-sitter";
import { cppMemberAccess } from "../lib/cppMemberAccess.js";
import { isInsideRecordBody } from "./documentationCoverageClassification.js";
import { typedefName } from "./documentationCoverageTypedef.js";

/** C/C++ records that open a scope for the members declared inside them. */
const RECORD_TYPES = new Set(["class_specifier", "struct_specifier", "union_specifier"]);

/**
 * True when the node, or a record it is nested in, is a private member.
 * `protected` members stay visible because subclasses use them as API.
 */
function isPrivateMember(node: Parser.SyntaxNode): boolean {
  for (let current: Parser.SyntaxNode | null = node; current !== null; current = current.parent) {
    const parent: Parser.SyntaxNode | null = current.parent;
    if (
      !parent ||
      !(parent.type === "field_declaration_list" || parent.type.startsWith("preproc_"))
    )
      continue;
    const access = cppMemberAccess(current);
    if (access === "private") return true;
    // Once this member is resolved, continue outside its record to check enclosing records.
    let body: Parser.SyntaxNode | null = parent;
    while (body?.type.startsWith("preproc_") === true) body = body.parent;
    if (body?.type !== "field_declaration_list") continue;
    if (access === null && body.parent?.type === "class_specifier") return true;
    current = body;
  }
  return false;
}

/** True when the node sits inside `namespace { ... }`, which has internal linkage. */
function isInAnonymousNamespace(node: Parser.SyntaxNode): boolean {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (current.type === "namespace_definition" && current.childForFieldName("name") === null) {
      return true;
    }
  }
  return false;
}

/** True for a `static` free function, which is visible only in its own file. */
function isStaticFreeFunction(node: Parser.SyntaxNode): boolean {
  const isStatic = node.children.some(
    (child) => child.type === "storage_class_specifier" && child.text === "static"
  );
  return isStatic && !isInsideRecordBody(node);
}

/** Visibility evidence available at a C/C++ declaration or definition. */
export type CVisibility = "anonymous" | "static" | "private" | "visibleMember" | "external";

/** Records where access or internal linkage is declared. */
export function cVisibility(node: Parser.SyntaxNode): CVisibility {
  if (isInAnonymousNamespace(node)) return "anonymous";
  if (isStaticFreeFunction(node)) return "static";
  if (isPrivateMember(node)) return "private";
  return isInsideRecordBody(node) ? "visibleMember" : "external";
}

/**
 * Splits a qualified name at each `::` outside template arguments, so the
 * `ns::Wrap<T>` inside `Box<ns::Wrap<T>>::get` stays within its segment.
 */
function splitScopes(name: string): string[] {
  const segments: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < name.length; index++) {
    if (index === start && /^\s*operator\b/.test(name.slice(start))) break;
    if (name[index] === "<") depth++;
    else if (name[index] === ">") depth = Math.max(0, depth - 1);
    else if (depth === 0 && name.startsWith("::", index)) {
      segments.push(name.slice(start, index));
      start = index + 2;
      index++;
    }
  }
  return [...segments, name.slice(start)];
}

/**
 * Drops template arguments from each `::` segment, so the out-of-line
 * `Box<T>::get` matches the `get` declared inside `template <class T> class Box`.
 * Operator segments keep their angle brackets (`operator<<`).
 */
function normalizeQualifiedName(name: string): string {
  return splitScopes(name.replace(/^::/, ""))
    .map((segment) => {
      if (/^\s*operator\b/.test(segment)) return segment.replace(/\s+/g, "");
      let stripped = segment;
      while (/<[^<>]*>/.test(stripped)) stripped = stripped.replace(/<[^<>]*>/g, "");
      return stripped.replace(/\s+/g, "");
    })
    .join("::");
}

/** Names of the namespaces and records enclosing a node, outermost first. */
function enclosingScopes(node: Parser.SyntaxNode): string[] {
  const scopes: string[] = [];
  for (let current = node.parent; current !== null; current = current.parent) {
    const isScope = current.type === "namespace_definition" || RECORD_TYPES.has(current.type);
    const name = isScope ? (current.childForFieldName("name")?.text ?? typedefName(current)) : null;
    if (name !== null) scopes.unshift(name);
  }
  return scopes;
}

/**
 * Builds the key that joins a header declaration with its definition in
 * another file: the fully qualified name, prefixed with the symbol kind so a
 * `struct stat` and a `stat()` function stay apart.
 */
export function cSymbolKey(node: Parser.SyntaxNode, name: string, isClass: boolean): string {
  const qualified = normalizeQualifiedName([...enclosingScopes(node), name].join("::"));
  return `${isClass ? "class" : "function"}:${qualified}`;
}
