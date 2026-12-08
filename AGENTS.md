# AGENTS.md

MCP server providing codebase analysis tools for AI assistants. Run `npm run check` and `npm run test`.

## Tests

- Name each test module for the behaviour it pins.
- Never skip silently. A missing dependency or fixture is a failure, not a skip.
- Don't hand-write fake responses. Record the real response as a fixture and test against it.
- Failure handling and fixtures: [docs/testing.md](docs/testing.md).

## Code

- Never silence a linter, type checker or test (`noqa`, `type: ignore`, `eslint-disable`, `@ts-ignore`, `skip`). Fix the cause, or stop and ask.
  Exception: `@ts-expect-error` in a test that passes an invalid type on purpose.

## Before finishing

- Source/test changes must pass [docs/code-quality.md](./docs/code-quality.md).

## This file

- Keep it under 2 KB. Put detail in topic files and link to them here.

## Topic files

- [docs/agent-workflow.md](./docs/agent-workflow.md): commands, method, navigation, skills and agents
- [docs/codex-workflows.md](./docs/codex-workflows.md): Codex entrypoints and adapters
