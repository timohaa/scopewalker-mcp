import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createServer } from "./server.js";
import { deadCodeResultSchema } from "./types/deadCode.js";

const client = new Client({ name: "filters", version: "1" });
let path: string;

beforeAll(async () => {
  path = await mkdtemp(join(tmpdir(), "scopewalker-filter-"));
  const files = {
    "main.go": "package p\nfunc helper() {}",
    "main_test.go": "package p\nfunc TestHelper() { helper() }",
    "widget.ts": "export class Widget {private hidden() {}}\nfunction unused() {}",
    "view.tsx": 'import {Widget} from "./widget"; new Widget()["hidden"]()',
  };
  await Promise.all(
    Object.entries(files).map(([name, source]) => writeFile(join(path, name), source))
  );
  const [left, right] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer().connect(left), client.connect(right)]);
});

afterAll(async () => {
  await client.close();
  await rm(path, { recursive: true, force: true });
});

it.each([
  ["keeps every caller with no filters", {}, 4, []],
  ["keeps every caller with empty filter lists", { extensions: [], ignore_patterns: [] }, 4, []],
  [
    "demotes a Go helper whose only caller is ignored",
    { ignore_patterns: ["*_test.go"] },
    3,
    ["helper"],
  ],
  [
    "demotes TS members whose only caller is filtered out",
    { extensions: ["ts", "go"] },
    3,
    ["Widget", "hidden"],
  ],
] as const)("%s", async (_name, filters, count, review) => {
  const response = await client.callTool({
    name: "find_dead_code",
    arguments: { path, ...filters },
  });
  const result = deadCodeResultSchema.parse(response.structuredContent);
  expect(result.summary).toMatchObject({
    files_scanned: count,
    files_skipped: 0,
    scan_complete: true,
  });
  expect(result.dead_code.map((item) => item.name)).toEqual(["unused"]);
  expect(result.unreferenced_exports.map((item) => item.name).sort()).toEqual(review);
});
