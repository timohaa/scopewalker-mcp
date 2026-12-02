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

/** Selects statement bodies while excluding the conditional expression. */
function branchBodies(node: Node): Node[] {
  if (["begin", "ensure", "rescue", "body_statement"].includes(node.type)) return [node];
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

/** Applies a trailing visibility call to a preceding definition on its receiver. */
function applyMarks(node: Node, entries: Entry[]): void {
  const marks = readRetroactiveMarks(node, "ruby");
  if (marks) {
    const receiver =
      node.childForFieldName("method")?.text.endsWith("_class_method") === true ? "self" : "";
    for (const name of marks.names) {
      const target = entries.findLast((e) => e.receiver === receiver && e.method.name === name);
      if (target && !name.startsWith("_")) target.method.visibility = marks.visibility;
    }
  }
}

/** Reads declarations in order, confining branch-specific visibility to its body. */
export function rubyMembers(body: Node, initial: MethodVisibility = "public", depth = 0): Entry[] {
  if (depth > MAX_WALK_DEPTH) return [];
  const entries: Entry[] = [];
  let section = initial;
  for (const node of body.namedChildren) {
    const marker = readSectionMarker(node, "ruby");
    if (marker) {
      section = marker;
      continue;
    }
    if (node.type === "method" || node.type === "singleton_method") {
      entries.push(...entry(node, node.type === "method" ? section : "public"));
      continue;
    }
    for (const inline of readInlineVisibilityCall(node, "ruby"))
      entries.push(...entry(inline.methodNode, inline.visibility));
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
