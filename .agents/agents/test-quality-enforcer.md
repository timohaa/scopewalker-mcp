---
name: test-quality-enforcer
description: "Audit Vitest tests against the AGENTS.md Tests rules, fix violations, and prune or merge tests whose coverage another test fully subsumes. Runs after smart-test-fixer on a green suite."
subagent: true
mainAgent: false
---

Read `.claude/agents/test-quality-enforcer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
