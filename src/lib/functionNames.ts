import type Parser from "tree-sitter";

/** Identifier node types that hold a function's name across the supported grammars. */
const NAME_NODE_TYPES = [
  "identifier",
  "property_identifier",
  "field_identifier",
  "private_property_identifier",
];

// C and C++ wrap the function_declarator in one node per level of indirection, so
// `struct Foo **make()` is pointer_declarator > pointer_declarator > function_declarator
// and `void (*fptr(int))(int)` adds a parenthesized_declarator. The name sits at the
// bottom of that chain, never among function_definition's direct children, which is
// why every pointer-returning C function used to be reported as <anonymous>.
const DECLARATOR_TYPES = [
  "function_declarator",
  "pointer_declarator",
  "reference_declarator", // C++ `int &f()` and `int &&f()`
  "parenthesized_declarator",
  "variadic_declarator",
  "array_declarator",
  "attributed_declarator",
];

// A declarator names its function differently by context: free functions use
// `identifier`, in-class members `field_identifier`, out-of-line definitions
// `qualified_identifier` (`Widget::resize`), and C++ special members
// `destructor_name` (`~Widget`) or `operator_name` (`operator=`). An explicit
// specialization (`template<> void foo<int>()`) uses `template_function`, and its
// name keeps the arguments that tell it apart from the primary template.
const DECLARATOR_NAME_TYPES = [
  "identifier",
  "field_identifier",
  "qualified_identifier",
  "destructor_name",
  "operator_name",
  "template_function",
];

// Anonymous function forms that take their name from whatever binds them.
const ASSIGNED_NAME_TYPES = ["arrow_function", "function_expression", "generator_function"];

/**
 * Walks a C/C++ declarator chain down to the declared name.
 *
 * An abstract declarator (`int (*)(void) {}`) yields a zero-width identifier, so
 * the empty check keeps an empty string out of the results.
 */
function extractDeclaratorName(node: Parser.SyntaxNode): string | null {
  const name = declaratorChain(node).at(-1);
  if (name === undefined) return null;
  const conversion = conversionOperator(name);
  if (conversion !== null) return conversion.text;
  return DECLARATOR_NAME_TYPES.includes(name.type) && name.text !== "" ? name.text : null;
}

/**
 * Reads a conversion operator (`operator bool() const`, `W::operator T&()`).
 *
 * Its `operator_cast` node holds the parameter list too, so no node spans the
 * name alone: the text keeps the target type and any class qualification, and
 * stops before the parameters.
 */
function conversionOperator(
  name: Parser.SyntaxNode
): { fn: Parser.SyntaxNode; text: string } | null {
  let operator: Parser.SyntaxNode | null = name;
  while (operator?.type === "qualified_identifier") operator = operator.childForFieldName("name");
  if (operator?.type !== "operator_cast") return null;
  let fn = operator.childForFieldName("declarator");
  while (fn && fn.type !== "abstract_function_declarator") {
    fn =
      fn.childForFieldName("declarator") ??
      fn.namedChildren.find((child) => child.type.endsWith("_declarator")) ??
      null;
  }
  const parameters = fn?.childForFieldName("parameters");
  if (!fn || !parameters) return null;
  return { fn, text: name.text.slice(0, parameters.startIndex - name.startIndex).trimEnd() };
}

/** Follows declarator fields and transparent wrappers towards the declared name. */
export function declaratorChain(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const chain = [node];
  let current = node;
  while (DECLARATOR_TYPES.includes(current.type)) {
    const next =
      current.childForFieldName("declarator") ??
      current.namedChildren.find(
        (child) =>
          DECLARATOR_TYPES.includes(child.type) || DECLARATOR_NAME_TYPES.includes(child.type)
      );
    if (!next) break;
    chain.push(next);
    current = next;
  }
  return chain;
}

/** Reads an identifier-valued binding field, preserving private name syntax. */
function identifierField(node: Parser.SyntaxNode, field: string): string | null {
  const name = node.childForFieldName(field);
  return name !== null && NAME_NODE_TYPES.includes(name.type) ? name.text : null;
}

/** Names an assignment target: a bare identifier, or the property in `exports.foo = ...`. */
function extractAssignmentTargetName(left: Parser.SyntaxNode | null): string | null {
  if (left === null) return null;
  if (left.type === "identifier") return left.text;
  if (left.type !== "member_expression") return null;

  return identifierField(left, "property");
}

/**
 * Reads the name an anonymous TS/JS function is bound to.
 *
 * Only the immediate parent is consulted. A callback (`arr.map(x => x)`), an IIFE,
 * and an array element all sit under a node that binds no name, so they stay
 * anonymous instead of borrowing a name from further up the tree.
 */
function extractAssignedName(node: Parser.SyntaxNode): string | null {
  const parent = node.parent;
  if (parent === null) return null;

  if (
    ["variable_declarator", "public_field_definition", "field_definition"].includes(parent.type)
  ) {
    if (parent.childForFieldName("value")?.id !== node.id) return null;
    return identifierField(parent, parent.type === "field_definition" ? "property" : "name");
  }

  if (parent.type === "pair") {
    return identifierField(parent, "key");
  }

  if (parent.type === "assignment_expression") {
    return extractAssignmentTargetName(parent.childForFieldName("left"));
  }

  return null;
}

/**
 * Extracts a function node's name, or null when it has none.
 *
 * Shared by get_functions, get_complexity_metrics, and get_prop_drilling: kept
 * separate copies had drifted, so the same C function was named in one tool and
 * `<anonymous>` in another.
 */
export function extractFunctionName(node: Parser.SyntaxNode): string | null {
  if (node.type === "function_definition") {
    // Python shares the node name but has no declarator, so only C/C++ take this
    // path. Checked first because a C++ return type can itself be a qualified_identifier.
    const declarator = node.childForFieldName("declarator");
    if (declarator !== null) return extractDeclaratorName(declarator);
  }

  // Every function node in the nine supported languages either carries a `name`
  // field or is one of the anonymous forms below, so no positional identifier
  // scan is needed — and a scan is what used to mistake an arrow's parameter for
  // its name.
  const nameField = node.childForFieldName("name");
  if (nameField !== null) return nameField.text;

  return ASSIGNED_NAME_TYPES.includes(node.type) ? extractAssignedName(node) : null;
}

interface DeclaredFunction {
  name: Parser.SyntaxNode;
  fn: Parser.SyntaxNode;
  text: string;
}

/**
 * Finds the declared name and its parameter-owning function declarator.
 *
 * `text` is the name to display. It differs from `name.text` for a conversion
 * operator, whose `fn` is an `abstract_function_declarator` inside the name node.
 */
function functionFromRoot(root: Parser.SyntaxNode): DeclaredFunction | null {
  const chain = declaratorChain(root);
  const name = chain.pop();
  if (!name) return null;
  const conversion = conversionOperator(name);
  if (conversion) return { name, ...conversion };
  if (!DECLARATOR_NAME_TYPES.includes(name.type) || !name.text) return null;
  const fn = chain.findLast(
    (part) => !["parenthesized_declarator", "attributed_declarator"].includes(part.type)
  );
  return fn?.type === "function_declarator" ? { name, fn, text: name.text } : null;
}

/** Reads every callable declarator in a C/C++ declaration, in source order. */
export function declaredFunctions(node: Parser.SyntaxNode): DeclaredFunction[] {
  return node
    .childrenForFieldName("declarator")
    .map(functionFromRoot)
    .filter((fn) => fn !== null);
}

/** Returns the first function declared by a node. */
export function declaredFunction(node: Parser.SyntaxNode): DeclaredFunction | null {
  return declaredFunctions(node)[0] ?? null;
}
