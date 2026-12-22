# Agent Workflow

- After changing a tool, verify its output with the tool itself or its tests. `npm run check` does not run tests.
- Check [known-bugs.md](./known-bugs.md) before chasing unexpected tool output.
- See [patterns.md](./patterns.md) for code layout and [TOOLS.md](../TOOLS.md) for the tool reference.
- `/polish` runs the quality pipeline with the agents in `.claude/agents/`.

## Turnwarden

When the `turnwarden` MCP server is available, follow its coordination rules. These points apply them to this repository:

- `npm run check`, `npm run lint:fix` and `npm run format` can rewrite any file in `src/`. Hold an edit lease on `src/` while they run, or use the non-fixing scripts in [code-quality.md](./code-quality.md#scope).
- Run the full suite, coverage, and multi-file Vitest commands through the test lock: `turnwarden run --name agent-tests -- npm run test`. A single-file `npx vitest run <file>` can skip the lock.
- Release edit leases before running tests. The exception is a deliberately broken target: keep its lease until you restore it.
