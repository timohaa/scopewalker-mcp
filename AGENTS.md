# AGENTS.md

MCP server providing codebase analysis tools for AI assistants.
Run `npm run check` and `npm run test`; `npm run check` does not run tests.
After changing a tool, verify its output with the tool itself or its tests.

## Code & quality

- The only allowed checker suppression is `@ts-expect-error` in a test that passes an invalid type on purpose.
- Source and test changes must pass [docs/code-quality.md](./docs/code-quality.md).
- Check [docs/known-bugs.md](./docs/known-bugs.md) before chasing unexpected tool output.
- See [docs/patterns.md](./docs/patterns.md) for code layout and [TOOLS.md](./TOOLS.md) for the tool reference.

## Tests

See [docs/patterns.md](./docs/patterns.md#testing) for harness and helper usage.

- Name each test module for the behaviour it pins.
- A missing dependency or fixture is a failure, not a skip.
- Run the real `tokei` binary and real parsers on files written by the test. Wrap real functions in a spy (`vi.fn(actual.analyze)`) to assert call arguments.
- Mock an external tool only to inject a fault it cannot produce on demand (spawn error, timeout, oversized output). Prefer real failures such as `vi.stubEnv("PATH", "")` for a missing binary.
- Inline mocks of this repository's own modules are fine for wiring and fault injection, not for faking a tool's success payload.
- Recorded inputs live in `src/__fixtures__/` and `tests/fixtures/`. Keep recordings that glob tests must not list (such as `tests/fixtures/tokei/sample-ts.json`) outside `src/__fixtures__/`, and scrub secrets and personal data before committing.
- Wait on an observable condition; do not add sleeps or widen timeouts to hide a race.

## Shared workspaces

When the `turnwarden` MCP server is available:

- `npm run check`, `npm run lint:fix`, and `npm run format` can rewrite any file in `src/`. Hold an edit lease on `src/` while they run, or use the non-fixing scripts in [docs/code-quality.md](./docs/code-quality.md#scope).
- Run the full suite, coverage, and multi-file Vitest commands through `turnwarden run --name agent-tests -- npm run test` (single-file `npx vitest run <file>` may skip the lock).
- Keep an edit lease on a deliberately broken target until it is restored.
