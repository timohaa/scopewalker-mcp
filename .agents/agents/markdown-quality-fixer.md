---
name: markdown-quality-fixer
description: "Find changed Markdown files and fix all markdownlint and table-formatting problems. Use after Markdown changes and before commits."
subagent: true
mainAgent: false
---

Read `.claude/agents/markdown-quality-fixer.md` from the repository root and follow its Markdown body as your workflow for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools (mapping `Read`/`Edit`/`Write`/`Bash`/`Glob`/`Grep`/`WebSearch` to native file, shell, and search tools, using `rg` or shell searches as needed). Report any unavailable tools or checks you could not run without claiming they passed.
