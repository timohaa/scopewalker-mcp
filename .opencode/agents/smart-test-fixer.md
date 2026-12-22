---
name: smart-test-fixer
description: "Run checks and tests, then fix every failure. Use recent Git changes to decide whether code or tests are wrong."
mode: subagent
---

# smart-test-fixer

Read `.claude/agents/smart-test-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`model`, `tools`, `mcpServers`). Use your available OpenCode tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
