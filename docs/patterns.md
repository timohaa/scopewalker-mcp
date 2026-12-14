# Code Patterns

## Module Layout

Each tool lives in `src/tools/[toolName].ts`. That file holds the zod `inputSchema`, registration, and handler. Move analysis logic into sibling helper modules before the tool reaches 300 lines. Use `[toolName]Helpers.ts`, then concern-named files such as `codeInventoryVisibility.ts`. Tests sit beside the code as `[toolName].test.ts`. Split focused suites by concern, as in `complexityMetrics.jsx.test.ts`.

## MCP Tool Registration

```typescript
export function registerToolNameTool(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "tool_name",
    {
      title: "Tool Name",
      description: "Tool description",
      inputSchema: { path: pathSchema },
      outputSchema: withResponseMeta(toolNameResultSchema),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const pathValidation = await validatePath(args.path, await context.getClientRoots());
      if (!pathValidation.valid) {
        return createErrorResponse(pathValidation.error);
      }
      // Implementation
      return createSuccessResponse(result, { itemCount: items.length });
    }
  );
}
```

Define the result as a Zod schema in `src/types/` and derive its type with `z.infer`. The SDK validates every successful result against `outputSchema`, and `src/server.outputSchema.test.ts` calls each tool through a real client. Add a case there for every result variant. Shared parameters (`path`, `include_hidden`, `ignore_patterns`, `extensions`, `max_depth`, `max_files`, `summary_only`) take their schema and description from `src/utils/schemaLimits.ts`.

AST-based file-scanning tools generally use this handler shape after `validatePath`:

1. Discover files with `findScanFiles(pathValidation, args)` in `src/lib/scanFiles.ts` (calls `findFiles` with `allowedRoot` for a directory; for a file, returns a single-element list that `extensions` still filters, so a file outside the filter yields an empty list).
2. Iterate that list with `walkSourceFiles({ filePaths, basePath, isDirectory, maxFiles: args.max_files, signal })` from `src/lib/sourceFileWalker.ts` (the argument is a `SourceScan`; pass it down to helpers as one value). It yields `{ fullPath, relativePath, language, grammar, code }`. It handles language detection, the `isFileWithinSizeLimit` guard (`DEFAULT_MAX_FILE_BYTES`, 1 MB), and the read, skipping silently on each. Files that fail to parse are the caller's to skip. Take `signal` from the handler's second argument (`async (args, { signal }) => ...`) and put it in the `SourceScan`; the walker calls `signal.throwIfAborted()` before the first file and before each later one, so a cancelled request stops the analysis. Tokei-backed handlers pass `signal` in the options to `analyze` (`src/lib/tokei.ts`), which kills the child process in `collectTokeiOutput` (`src/lib/tokeiCollect.ts`) on abort.
3. Pass `args.max_files` to the walker rather than slicing the path list first. The walker counts files it yields. Unsupported and oversized files therefore do not spend the budget. Slicing first caused `max_files: 1` to analyze nothing when a README led the directory.
4. Sort results and slice to `args.limit ?? DEFAULT_LIMIT` (20). Tools that accept `summary_only` return an empty details array when it is true.

New tools should copy this shape from an existing tool (e.g. `src/tools/complexityMetrics.ts`) rather than invent a variant.

Derive per-file counters from what the walker yields, not from `filePaths.length` — the two differ whenever the scan list holds anything unanalyzable.

## Tree-sitter Layer

Every AST-based tool reaches the syntax tree the same way:

```typescript
const { code, grammar } = file; // yielded by walkSourceFiles
const tree = await parseCode(code, grammar);
if (tree === null) continue;
walkNode(tree.rootNode, (node) => {
  /* match on node.type */
});
```

- `detectLanguage` and `parseCode` live in `src/lib/treeSitter.ts`. `detectLanguage` returns `null` for unsupported extensions. `parseCode` returns `null` when a grammar cannot load; other parser failures can throw. File-scanning callers catch those failures and skip the file.
- `walkNode` (`src/lib/astWalker.ts`) provides the shared pre-order traversal. It calls the callback on nodes through depth 500; deeper nodes are skipped. `codeInventoryHelpers.ts` and `complexityMetricsHelpers.ts` re-export it for their own tool modules. New tools should import it from `../lib/astWalker.js` directly.
- Grammars are lazily imported and cached per grammar in `src/lib/treeSitterGrammars.ts`. TSX uses its own grammar and shares the TypeScript analysis language. Adding a language means a loader there, an entry in `EXTENSION_MAP` (`treeSitter.ts`), and a member on `SupportedLanguage` (`src/types/languages.ts`).
- Node type names differ per grammar, so `node.type` matches need per-language lists. Copy the shape of `getFunctionNodeTypes` in `treeSitter.ts`. Grammar-name mismatches are the single most common source of entries in [known-bugs.md](./known-bugs.md). Check the node names against each grammar rather than assuming they carry over.
- `getFunctions` (function locations), `getComments`, and `countImports` already wrap the walk for the three cross-cutting queries. Prefer them over a fresh traversal.
- Function names come from `extractFunctionName` in `src/lib/functionNames.ts`. It unwraps C/C++ declarator chains and names TS/JS arrow functions from their binding. `get_functions`, `get_complexity_metrics`, and `get_prop_drilling` share it; do not add a per-tool copy.

## Server Registration

`createServer` in `src/server.ts` registers every tool and calls `applySchemaStrippingOverride`. The override removes `$schema` from each emitted JSON Schema. Zod v4 emits it, and some API providers silently reject tool definitions that include it. It replaces the SDK's `tools/list` handler and reads the private `_registeredTools` field. An upstream field rename would therefore break tool listing. `src/server.test.ts` checks the advertised names, absent `$schema`, and preserved descriptions. The override automatically covers each new `register*` call.

## Adding a Tool

A new tool touches, besides `src/tools/[toolName].ts` and its test:

- `src/types/[concern].ts` (Zod schema + `z.infer` type), exported from `src/types/index.ts`
- the `register*Tool(server, context)` call in `createServer()` in `src/server.ts`
- `EXPECTED_TOOLS` in `src/server.test.ts` and `CALLS` in `src/server.outputSchema.test.ts`
- `TOOLS.md` quick reference, the matching `docs/tools-*.md`, and the tool list and count in `README.md` and `docs/tools-overview.md`

## Error Handling

- Structured errors built with `createError(code, message, details)`, shaped `{ error: { code, message, path?, ...details } }`
- Codes: `PATH_NOT_FOUND`, `IO_ERROR`, `PARSE_ERROR`, `UNSUPPORTED_LANGUAGE`, `TOOL_NOT_AVAILABLE`, and more; see the full table in [tools-overview.md](./tools-overview.md#error-codes)
- Set `isError: true` for error responses

## Testing

```typescript
const handler = getToolHandler(registerMyTool, "tool_name");
const response = await handler({ path: testDir });
const result = parseContent(response) as ResultType;
```

`getToolHandler` registers the tool on a real `McpServer` with no client roots, reads its handler from the SDK's private `_registeredTools` registry, and calls it directly, so it does not validate `outputSchema`. Use `firstItem(list)` instead of `list[0]` when a test needs the first element. Cover schema conformance in `src/server.outputSchema.test.ts` and root resolution in `src/server.roots.test.ts`.

Keep setup (handler, shared fixtures) at module top level. For files a test writes, call `scratchDir()` or `scratchFiles()` from `src/testUtils/scratchDir.ts`: each call returns a fresh directory that is removed when the test ends. A test that builds its own directory must resolve it with `realpath`, or macOS `/private/var` vs `/var` breaks path assertions.

Shared test helpers live in `src/testUtils/`: `parseRoot()` and `firstNodeOfType()` in `syntaxNodes.ts` parse source and return a tree-sitter node, and `writeThresholdFixtures()` in `thresholdFixtures.ts` writes the `check_thresholds` fixture files. Reuse them before adding a local copy.
