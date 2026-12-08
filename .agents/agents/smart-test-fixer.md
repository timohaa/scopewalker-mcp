---
name: smart-test-fixer
description: "Run checks and tests, then fix every failure. Use recent Git changes to decide whether code or tests are wrong."
subagent: true
mainAgent: false
---

Read `.claude/agents/smart-test-fixer.md` from the repository root and follow its Markdown body as your workflow for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools (mapping `Read`/`Edit`/`Write`/`Bash`/`Glob`/`Grep`/`WebSearch` to native file, shell, and search tools, using `rg` or shell searches as needed). Report any unavailable tools or checks you could not run without claiming they passed.
