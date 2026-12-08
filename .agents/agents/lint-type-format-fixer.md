---
name: lint-type-format-fixer
description: "Run lint, typecheck, and Prettier, then fix every reported problem. Use after code changes and before commits."
subagent: true
mainAgent: false
---

Read `.claude/agents/lint-type-format-fixer.md` from the repository root and follow its Markdown body as your workflow for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools (mapping `Read`/`Edit`/`Write`/`Bash`/`Glob`/`Grep`/`WebSearch` to native file, shell, and search tools, using `rg` or shell searches as needed). Report any unavailable tools or checks you could not run without claiming they passed.
