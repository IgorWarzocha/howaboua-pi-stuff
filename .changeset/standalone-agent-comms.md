---
"@howaboua/agent-comms": patch
---

- Evolve `@howaboua/agent-board` into `@howaboua/agent-comms` serving both `board` and `notes` tools over MCP, HTTP, CLI, hooks (`agent-comms hook <claude|codex|antigravity>`), and Web UI tabs (`Board` | `Notes`).
- Store Notes in a separate `notes.sqlite` alongside `board.sqlite`, inject `Saved notes:` in `SessionStart` hooks, and add Codex `compact` session-start matching.
