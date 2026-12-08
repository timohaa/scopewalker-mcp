import type Parser from "tree-sitter";
import { MAX_WALK_DEPTH } from "../lib/astWalker.js";
import type { MethodInfo, MethodVisibility } from "../types/index.js";
import {
  readInlineVisibilityCall,
  readRetroactiveMarks,
  readSectionMarker,
} from "./codeInventoryMemberVisibility.js";

type Node = Parser.SyntaxNode;
interface Entry {
  node: Node;
  method: MethodInfo;
  receiver: string;
}

/** Records the name, receiver and visibility of one Ruby definition. */
function entry(node: Node, visibility: MethodVisibility): Entry[] {
  const name = node.childForFieldName("name")?.text;
  if (name === undefined) return [];
  return [
    {
      node,
      receiver: node.childForFieldName("object")?.text ?? "",
      method: {
        name,
        line: node.startPosition.row + 1,
        visibility: name.startsWith("_") ? "private" : visibility,
      },
    },
  ];
}

const MODIFIER_TYPES = ["if_modifier", "unless_modifier", "rescue_modifier"];

/** Selects the body of each `when`, `in` and `else` clause of a case. */
function caseBodies(node: Node): Node[] {
  return node.namedChildren.flatMap((clause) => {
    if (clause.type === "else") return [clause];
    const body = ["when", "in_clause"].includes(clause.type)
      ? clause.childForFieldName("body")
      : null;
    return body ? [body] : [];
  });
}

/** Selects statement bodies while excluding the conditional expression. */
function branchBodies(node: Node): Node[] {
  // A `rescue` clause holds its statements in a `then` child.
  if (["begin", "ensure", "rescue", "then", "body_statement"].includes(node.type)) return [node];
  if (node.type === "case" || node.type === "case_match") return caseBodies(node);
  const bodies: Node[] = [];
  let clause: Node | null = node;
  while (clause && ["if", "unless", "elsif"].includes(clause.type)) {
    const body = clause.childForFieldName("consequence");
    if (body) bodies.push(body);
    clause = clause.childForFieldName("alternative");
  }
  if (clause?.type === "else") bodies.push(clause);
  return bodies;
}

/** Names the receivers that define a class method: `self` and the enclosing constant. */
function classReceivers(node: Node): string[] {
  let owner = node.parent;
  while (owner && !["class", "module", "singleton_class", "program"].includes(owner.type))
    owner = owner.parent;
  const name =
    owner?.type === "class" || owner?.type === "module" ? owner.childForFieldName("name") : null;
  if (!name) return ["self"];
  return ["self", name.text, name.childForFieldName("name")?.text ?? name.text];
}

/** Applies a trailing visibility call to a preceding definition on its receiver. */
function applyMarks(node: Node, entries: Entry[]): void {
  const marks = readRetroactiveMarks(node);
  if (marks) {
    const receivers =
      node.childForFieldName("method")?.text.endsWith("_class_method") === true
        ? classReceivers(node)
        : [""];
    for (const name of marks.names) {
      const targets = entries.filter(
        (e) => receivers.includes(e.receiver) && e.method.name === name
      );
      if (!name.startsWith("_"))
        for (const target of targets) target.method.visibility = marks.visibility;
    }
  }
}

/** Reads the definitions one statement makes: a bare `def` or `private def x`. */
function definitions(node: Node, section: MethodVisibility): Entry[] {
  if (node.type === "method") return entry(node, section);
  if (node.type === "singleton_method") return entry(node, "public");
  return readInlineVisibilityCall(node).flatMap((inline) =>
    entry(inline.methodNode, inline.visibility)
  );
}

/** Reads declarations in order, confining branch-specific visibility to its body. */
export function rubyMembers(body: Node, initial: MethodVisibility = "public", depth = 0): Entry[] {
  if (depth > MAX_WALK_DEPTH) return [];
  const entries: Entry[] = [];
  let section = initial;
  for (const node of body.namedChildren) {
    // `def x; end if cond` defines x in place, while a visibility call under the
    // same modifier may never run, so only definitions are read through it.
    const guarded = MODIFIER_TYPES.includes(node.type) ? node.childForFieldName("body") : null;
    if (guarded) {
      entries.push(...definitions(guarded, section));
      for (const branch of branchBodies(guarded))
        entries.push(...rubyMembers(branch, section, depth + 1));
      continue;
    }
    const marker = readSectionMarker(node);
    if (marker) {
      section = marker;
      continue;
    }
    entries.push(...definitions(node, section));
    applyMarks(node, entries);
    for (const branch of branchBodies(node))
      entries.push(...rubyMembers(branch, section, depth + 1));
  }
  return entries;
}

const ownerMethods = new WeakMap<Node, Map<number, MethodInfo>>();
/** Resolves a standalone Ruby definition through its module or program body. */
export function rubyFunction(node: Node): MethodInfo | undefined {
  let owner = node.parent;
  while (
    owner &&
    ![
      "class",
      "singleton_class",
      "method",
      "singleton_method",
      "program",
      "module",
      "block",
      "do_block",
    ].includes(owner.type)
  )
    owner = owner.parent;
  if (!owner || !["program", "module"].includes(owner.type)) return undefined;
  let methods = ownerMethods.get(owner);
  if (!methods) {
    const body = owner.type === "program" ? owner : owner.childForFieldName("body");
    methods = new Map((body ? rubyMembers(body) : []).map((e) => [e.node.id, e.method]));
    ownerMethods.set(owner, methods);
  }
  return methods.get(node.id);
}
