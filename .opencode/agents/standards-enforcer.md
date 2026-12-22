---
name: standards-enforcer
description: "Fix actionable Scopewalker findings in the assigned scope and verify them with rescans and tests. Use after significant changes or for a full standards audit."
mode: subagent
---

# standards-enforcer

Read `.claude/agents/standards-enforcer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`model`, `tools`, `mcpServers`). Use your available OpenCode tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
