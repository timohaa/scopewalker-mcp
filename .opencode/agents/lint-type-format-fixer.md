---
name: lint-type-format-fixer
description: "Run lint, typecheck, and Prettier, then fix every reported problem. Use after code changes and before commits."
mode: subagent
---

# lint-type-format-fixer

Read `.claude/agents/lint-type-format-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`model`, `tools`, `mcpServers`). Use your available OpenCode tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
