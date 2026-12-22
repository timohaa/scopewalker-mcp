# AGENTS.md

MCP server providing codebase analysis tools for AI assistants. Run `npm run check` and `npm run test`.

## Tests

Read [docs/testing.md](./docs/testing.md) before writing or changing a test.

- Name each test module for the behaviour it pins.
- A missing dependency or fixture is a failure, not a skip.
- Don't hand-write fake responses. Record the real response as a fixture and test against it.

## Code

- The only allowed checker suppression is `@ts-expect-error` in a test that passes an invalid type on purpose.

## Shared workspaces

- If `turnwarden` is available, read [docs/agent-workflow.md](./docs/agent-workflow.md#turnwarden) before editing or running checks.

## Before finishing

- Source/test changes must pass [docs/code-quality.md](./docs/code-quality.md).

## This file

- Keep it under 5 KB. Put detail in topic files and link to them here.

## Topic files

- [docs/agent-workflow.md](./docs/agent-workflow.md): turnwarden, verification, references
- [docs/codex-workflows.md](./docs/codex-workflows.md): Codex entrypoints and adapters
