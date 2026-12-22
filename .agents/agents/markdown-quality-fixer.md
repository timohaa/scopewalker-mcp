---
name: markdown-quality-fixer
description: "Find changed Markdown files and fix all markdownlint and table-formatting problems. Use after Markdown changes and before commits."
subagent: true
mainAgent: false
---

Read `.claude/agents/markdown-quality-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
