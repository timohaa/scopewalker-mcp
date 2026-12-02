import { expect, it } from "vitest";
import { analysisLanguage, type GrammarId } from "../lib/treeSitterGrammars.js";
import { firstNodeOfType } from "../testUtils/syntaxNodes.js";
import type { SupportedLanguage } from "../types/index.js";
import { extractParameterNames, detectForwardedParameters } from "./propDrillingHelpers.js";

/** Node types that start a function in the grammars these cases use. */
const FUNCTION_TYPES = [
  "function_declaration",
  "function_definition",
  "method_definition",
  "method_declaration",
  "arrow_function",
  "function_expression",
  "function_item",
  "method",
];

const NAME_CASES: [string, SupportedLanguage, string, string[]][] = [
  [
    "simple typed TS parameters",
    "typescript",
    `function greet(name: string, age: number): void {}`,
    ["name", "age"],
  ],
  [
    "destructured object parameters",
    "typescript",
    `function render({ userId, theme }: Props): void {}`,
    ["userId", "theme"],
  ],
  [
    "arrow function parameters",
    "typescript",
    `const fn = (userId: string, isAdmin: boolean) => {};`,
    ["userId", "isAdmin"],
  ],
  [
    "rest parameter names",
    "typescript",
    `function log(message: string, ...args: unknown[]): void {}`,
    ["message", "args"],
  ],
  [
    "Python parameters, skipping self",
    "python",
    `def render(self, user_id, theme):\n    pass`,
    ["user_id", "theme"],
  ],
  [
    "Go parameter names",
    "go",
    `func handler(w http.ResponseWriter, r *http.Request) {}`,
    ["w", "r"],
  ],
  [
    "Java parameter names",
    "java",
    `class Foo { void process(String userId, int count) {} }`,
    ["userId", "count"],
  ],
  ["no names for a parameterless function", "typescript", `function doSomething(): void {}`, []],
  [
    "array destructuring parameters",
    "typescript",
    `function swap([first, second]: string[]): void {}`,
    ["first", "second"],
  ],
  [
    "renamed destructuring parameters: { userId: id }",
    "typescript",
    `function render({ userId: id, theme: t }: Props): void {}`,
    ["id", "t"],
  ],
  [
    "Rust parameter names",
    "rust",
    `fn handle(user_id: String, count: u32) -> bool { true }`,
    ["user_id", "count"],
  ],
  [
    "Python typed default parameters: x: int = 5",
    "python",
    `def f(x: int = 5, y=2):\n    pass`,
    ["x", "y"],
  ],
  ["all names from Go multi-name parameters: (a, b int)", "go", `func f(a, b int) {}`, ["a", "b"]],
  [
    "optional TS parameter names",
    "typescript",
    `function greet(name: string, title?: string): void {}`,
    ["name", "title"],
  ],
];

it.each(NAME_CASES)("extractParameterNames reads %s", async (_case, language, code, expected) => {
  const func = await firstNodeOfType(code, language, ...FUNCTION_TYPES);
  expect(extractParameterNames(func, language)).toEqual(expected);
});

const FORWARDING_CASES: [string, GrammarId, string, string[], string[]][] = [
  [
    "parameters passed to call expressions",
    "typescript",
    `function wrapper(userId: string, theme: string): void {\n  renderChild(userId);\n  console.log(theme);\n}`,
    ["userId", "theme"],
    ["userId", "theme"],
  ],
  [
    "JSX attribute forwarding via member expression",
    "tsx",
    `function Layout(props: { userId: string }) {\n  return <Sidebar userId={props.userId} />;\n}`,
    ["props"],
    ["props"],
  ],
  [
    "member expression forwarding in call arguments",
    "typescript",
    `function wrapper(config: Config): void {\n  init(config.apiKey);\n}`,
    ["config"],
    ["config"],
  ],
  [
    "spread attribute forwarding",
    "tsx",
    `function Wrapper(props: Props) {\n  return <Child {...props} />;\n}`,
    ["props"],
    ["props"],
  ],
  // userId is used via a method call on itself, not passed to another function.
  [
    "nothing for a parameter that is not forwarded",
    "typescript",
    `function process(userId: string): void {\n  const result = userId.toUpperCase();\n  return;\n}`,
    ["userId"],
    [],
  ],
  [
    "nothing when there are no parameter names",
    "typescript",
    `function noParams(): void { doSomething(); }`,
    [],
    [],
  ],
  [
    "forwarding in an arrow function with an expression body",
    "typescript",
    `const fn = (userId: string) => process(userId);`,
    ["userId"],
    ["userId"],
  ],
  [
    "forwarding in Python calls (argument_list nodes)",
    "python",
    `def outer(user_id):\n    inner(user_id)\n`,
    ["user_id"],
    ["user_id"],
  ],
  [
    "forwarding in Ruby method bodies (body_statement)",
    "ruby",
    `def outer(user_id)\n  inner(user_id)\nend\n`,
    ["user_id"],
    ["user_id"],
  ],
  [
    "JSX direct attribute forwarding: prop={prop}",
    "tsx",
    `function Widget({ userId }: Props) {\n  return <Child userId={userId} />;\n}`,
    ["userId"],
    ["userId"],
  ],
];

it.each(FORWARDING_CASES)(
  "detectForwardedParameters finds %s",
  async (_case, grammar, code, params, expected) => {
    const func = await firstNodeOfType(code, grammar, ...FUNCTION_TYPES);
    expect(detectForwardedParameters(func, params, analysisLanguage(grammar)).sort()).toEqual(
      expected.sort()
    );
  }
);
