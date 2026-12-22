---
name: standards-enforcer
description: "Fix actionable Scopewalker findings in the assigned scope and verify them with rescans and tests. Use after significant changes or for a full standards audit."
subagent: true
mainAgent: false
---

Read `.claude/agents/standards-enforcer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
