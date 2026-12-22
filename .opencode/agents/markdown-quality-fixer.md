---
name: markdown-quality-fixer
description: "Find changed Markdown files and fix all markdownlint and table-formatting problems. Use after Markdown changes and before commits."
mode: subagent
---

# markdown-quality-fixer

Read `.claude/agents/markdown-quality-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`model`, `tools`, `mcpServers`). Use your available OpenCode tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
