import { describe, expect, it } from "vitest";
import { exportFlags, inventoryItems, methodNames } from "../testUtils/inventoryItems.js";

/**
 * TypeScript `declare` forms and namespaces: an ambient declaration wraps the
 * declared node, a `declare class` spells its methods as signatures, and a
 * namespace or `declare module` body is a scope of its own.
 */

describe("codeInventory - TypeScript declare forms", () => {
  it("reads the export marker through `declare`", async () => {
    const items = await inventoryItems(
      "ambient.d.ts",
      `export declare class Shown { run(): void; }
export declare const limit: number;
declare class Hidden { run(): void; }
`
    );

    expect(exportFlags(items)).toEqual([
      ["Shown", true],
      ["limit", true],
      ["Hidden", false],
    ]);
  });

  it("lists the method signatures of a declare class with their visibility", async () => {
    const items = await inventoryItems(
      "ambient.d.ts",
      `declare class Client {
  connect(): void;
  private reset(): void;
  timeout: number;
}
`
    );

    expect(items[0]?.methods).toEqual([
      { name: "connect", line: 2, visibility: "public" },
      { name: "reset", line: 3, visibility: "private" },
    ]);
  });

  it("lists an overloaded method once", async () => {
    const items = await inventoryItems(
      "overloads.ts",
      `class Parser {
  parse(input: string): void;
  parse(input: number): void;
  parse(input: unknown): void {
    void input;
  }
}
declare class Ambient {
  read(): void;
  read(size: number): void;
  close(): void;
}
`
    );

    expect(items[0]?.methods).toEqual([{ name: "parse", line: 4, visibility: "public" }]);
    expect(methodNames(items, "Ambient")).toEqual(["read", "close"]);
  });

  it('does not list a var declared inside `declare module "x"`', async () => {
    const items = await inventoryItems(
      "shim.d.ts",
      `declare module "ext" {
  var leaked: number;
}
var real = 1;
`
    );

    expect(items.map((item) => item.name)).toEqual(["real"]);
  });

  it('does not mark an export inside `declare module "x"` as this file\'s export', async () => {
    const items = await inventoryItems(
      "shim.d.ts",
      `declare module "ext" {
  export class Foreign {}
}
`
    );

    expect(exportFlags(items)).toEqual([["Foreign", false]]);
  });
});

describe("codeInventory - TypeScript ambient functions and overloads", () => {
  it("lists an ambient function with its export marker", async () => {
    const items = await inventoryItems(
      "ambient.ts",
      `declare function provided(): void;
export declare function shared(): void;
declare function later(): void;
export { later };
`
    );

    expect(items).toEqual([
      { name: "provided", type: "function", line: 1, exported: false },
      { name: "shared", type: "function", line: 2, exported: true },
      { name: "later", type: "function", line: 3, exported: true },
    ]);
  });

  it("lists an ambient function with several overloads once, at the last one", async () => {
    const items = await inventoryItems(
      "ambient.d.ts",
      `export declare function read(): string;
export declare function read(size: number): string;
export declare const between: number;
export declare function read(size: number, encoding: string): string;
export function plain(): void;
export function plain(flag: boolean): void;
`
    );

    expect(items).toEqual([
      { name: "between", type: "constant", line: 3, exported: true },
      { name: "read", type: "function", line: 4, exported: true },
      { name: "plain", type: "function", line: 6, exported: true },
    ]);
  });

  it("lists an ordinary overloaded function once, at its implementation", async () => {
    const items = await inventoryItems(
      "overloads.ts",
      `function parse(input: string): void;
function parse(input: number): void;
function parse(input: unknown): void {
  void input;
}
export function format(value: string): string;
export function format(value: number): string;
export function format(value: unknown): string {
  return String(value);
}
`
    );

    expect(items).toEqual([
      { name: "parse", type: "function", line: 3, exported: false },
      { name: "format", type: "function", line: 8, exported: true },
    ]);
  });

  it("keeps same-named functions of different containers apart", async () => {
    const items = await inventoryItems(
      "scopes.d.ts",
      `declare function open(): void;
declare namespace Files {
  function open(path: string): void;
  function open(path: string, mode: number): void;
}
export declare namespace Api {
  export function open(url: string): void;
}
`
    );

    expect(items).toEqual([
      { name: "open", type: "function", line: 1, exported: false },
      { name: "open", type: "function", line: 4, exported: false },
      { name: "open", type: "function", line: 7, exported: true },
    ]);
  });

  it("does not mark a function of `declare global` or `declare module` as this file's export", async () => {
    const items = await inventoryItems(
      "shim.d.ts",
      `export {};
declare global {
  function installed(): void;
}
declare module "ext" {
  export function foreign(): void;
  export function foreign(flag: boolean): void;
}
`
    );

    expect(exportFlags(items)).toEqual([
      ["installed", false],
      ["foreign", false],
    ]);
  });
});

describe("codeInventory - TypeScript namespaces", () => {
  it("marks a namespace member exported only when the namespace is exported", async () => {
    const items = await inventoryItems(
      "namespaces.ts",
      `namespace Internal {
  export function inner() {}
  export class InnerClass {}
}
export namespace Api {
  export function outer() {}
  function helper() {}
  namespace Nested {
    export function deep() {}
  }
}
export declare namespace Typings {
  export class Declared {}
}
`
    );

    expect(exportFlags(items)).toEqual([
      ["inner", false],
      ["InnerClass", false],
      ["outer", true],
      ["helper", false],
      ["deep", false],
      ["Declared", true],
    ]);
  });

  it("does not list a var declared inside a namespace or legacy module body", async () => {
    const items = await inventoryItems(
      "namespaces.ts",
      `namespace Modern {
  var inside = 1;
}
module Legacy {
  var alsoInside = 2;
}
var top = 3;
`
    );

    expect(items.map((item) => item.name)).toEqual(["top"]);
  });
});
