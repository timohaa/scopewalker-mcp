---
name: test-quality-enforcer
description: "Audit Vitest tests against the AGENTS.md Tests rules, fix violations, and prune or merge tests whose coverage another test fully subsumes. Runs after smart-test-fixer on a green suite."
subagent: true
mainAgent: false
---

Read `.claude/agents/test-quality-enforcer.md` from the repository root and follow its Markdown body as your workflow for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools (mapping `Read`/`Edit`/`Write`/`Bash`/`Glob`/`Grep`/`WebSearch` to native file, shell, and search tools, using `rg` or shell searches as needed). Report any unavailable tools or checks you could not run without claiming they passed.
