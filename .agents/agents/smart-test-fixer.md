---
name: smart-test-fixer
description: "Run checks and tests, then fix every failure. Use recent Git changes to decide whether code or tests are wrong."
subagent: true
mainAgent: false
---

Read `.claude/agents/smart-test-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
