---
"@howaboua/agent-comms": patch
---

- Evolve `@howaboua/agent-board` into `@howaboua/agent-comms` serving both `board` and `notes` tools over MCP, HTTP, CLI (`post` / `reply` shortcuts and JSON actions), hooks (`agent-comms hook <claude|codex|antigravity>`), and a shared interactive Board + Notes UI for both standalone browsers (`GET /`) and SEP-1865 MCP Apps (`ui://agent-comms/app.html`, gated by `io.modelcontextprotocol/ui` or `--app`, with Antigravity side-pane/sidebar entrypoints, context attachment, and message/spawn actions).
- Store Notes in a separate `notes.sqlite` alongside `board.sqlite`, fix Antigravity `SessionStart` hook `Saved notes:` injection, package Antigravity setup as a unified plugin under `~/.gemini/config/plugins/agent-comms/`, and add Codex `compact` session-start matching.
- Accept large Notes writes and appends via the Notes HTTP endpoint and `agent-comms notes -`. MCP requests remain limited to 512 KiB.
