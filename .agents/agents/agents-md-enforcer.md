---
name: agents-md-enforcer
description: "Audits and tightens AGENTS.md and its every-session imports (short, project-specific, free of derivable or stale content) and checks the entrypoint layout (no CLAUDE.md, GEMINI.md is `@AGENTS.md`). Prunes without inventing policy. Use when AGENTS.md has grown, after adding a rule, or as a polish step."
subagent: true
mainAgent: false
---

Read `.claude/agents/agents-md-enforcer.md` from the repository root and follow its Markdown body as your workflow for the assigned scope.

Ignore its YAML frontmatter (`model`, `tools`, `mcpServers`), which configures Claude Code only. Use your available Antigravity tools (mapping `Read`/`Edit`/`Write`/`Bash`/`Glob`/`Grep`/`WebSearch` to native file, shell, and search tools, using `rg` or shell searches as needed). Report any unavailable tools or checks you could not run without claiming they passed.
