---
name: lint-type-format-fixer
description: "Run lint, typecheck, and Prettier, then fix every reported problem. Use after code changes and before commits."
subagent: true
mainAgent: false
---

Read `.claude/agents/lint-type-format-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
