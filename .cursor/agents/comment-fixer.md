---
name: comment-fixer
description: "Fix code comments and actionable documentation-coverage findings in assigned source files. Defaults to uncommitted changes; pass `full` for all source files."
---

Read `.claude/agents/comment-fixer.md` from the repository root and follow its Markdown body for the assigned scope.

Ignore Claude-specific frontmatter fields (`tools`, `mcpServers`). Use your available Cursor tools, respect assigned file ownership, do not commit unless assigned, and report any unavailable checks without claiming they passed.
