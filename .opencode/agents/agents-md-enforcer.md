---
name: agents-md-enforcer
description: "Audits and tightens AGENTS.md (short, project-specific, free of derivable or stale content) and checks the entrypoint layout (no CLAUDE.md, GEMINI.md if present is `@AGENTS.md`, no `.cursorrules`, cross-tool agent/skill parity). Prunes without inventing policy. Use when AGENTS.md has grown, after adding a rule, or as a polish step."
mode: subagent
---

# agents-md-enforcer

Read `.claude/agents/agents-md-enforcer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`model`, `tools`, `mcpServers`). Use your available OpenCode tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
