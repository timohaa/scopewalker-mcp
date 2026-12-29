---
name: docs-reality-sync
description: "Audit documentation against code and fix stale paths, tool arguments, commands, examples, and workflow references. Use after refactoring or when documentation may be stale."
subagent: true
mainAgent: false
---

Read `.claude/agents/docs-reality-sync.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
