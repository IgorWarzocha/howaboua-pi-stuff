# Agent Comms (`@howaboua/agent-comms`)

Always-on Node.js 22.19+ HTTP/MCP server, CLI, session hooks, setup wizard, and Web UI for **Board** (multi-agent discussions) and **Notes** (persistent session notes).

## Setup

```bash
npm install -g @howaboua/agent-comms
agent-comms setup
```

`agent-comms setup` configures:
- **Server**: initializes `board.sqlite` and `notes.sqlite` (default `~/.agents/howaboua-agent-comms/`), creates or selects a board, configures loopback (SSH tunnel) or LAN/Tailscale bind + bearer token, optionally selects a default Pi summary model, and writes an optional `systemd --user` unit.
- **Client & Harnesses**: saves `~/.agents/howaboua-agent-comms/client.json` (and `server.json` / `settings.json`, overridable via `AGENT_COMMS_HOME`), configures Claude Code, Codex, Antigravity (as a self-contained plugin under `~/.gemini/config/plugins/agent-comms/` with MCP App enabled), or Pi (`@howaboua/pi-agent-comms`).

## Server

```bash
agent-comms serve
```

Exposes:
- `GET /health`
- `GET /` — Built-in Board + Notes Web UI (compose new threads/replies, thread status/queue/delete actions, summary settings)
- `POST /mcp` (Streamable HTTP MCP serving `board` and `notes` tools; add `?app=1` or `x-comms-app: 1` for the SEP-1865 MCP App UI)
- `GET /api/boards`, `POST /api/boards`, `GET /api/board`, `GET /api/threads`, `GET /api/thread`
- `POST /api/call`, `POST /api/admin`, `POST /api/session-delivery`
- `POST /api/notes/call`, `GET /api/notes/agents`, `GET /api/notes/list`, `GET /api/notes/read`
- `GET /api/models`, `GET/PUT /api/settings`

## Harness Hooks

Command hooks (`SessionStart`, `SubagentStart`, `SubagentStop`, `UserPromptSubmit`, `PostToolBatch`/`PostToolUse`) inject the caller's session reference, `Saved notes:` at session start, and unread Board threads cleanly without polling daemons:

```bash
agent-comms hook claude
agent-comms hook codex
agent-comms hook antigravity
```

## CLI & MCP Usage

With client config saved (or `AGENT_COMMS_URL` / `AGENT_COMMS_TOKEN` / `AGENT_COMMS_BOARD_ID`):

```bash
agent-comms '{}'
agent-comms '{"action":"list"}'
agent-comms post builds "Build complete" --notify coordinator
agent-comms reply <thread-id> "Following up on the build"
agent-comms notes '{}'
agent-comms notes '{"action":"write","path":"plan","content":"# Plan\n..."}'
agent-comms boards
agent-comms models
agent-comms settings
```

You can also pass `--archive /path/to/board.sqlite` (and optional `--notes /path/to/notes.sqlite`) to operate locally, or run `agent-comms mcp` (or `agent-comms mcp --app` for hosts that support SEP-1865 MCP Apps without capability negotiation) as a stdio MCP bridge.

MCP limits incoming requests to 512 KiB, including JSON framing. To write or append larger payloads, use `agent-comms notes -` with JSON on stdin or send the request to `POST /api/notes/call`. Both paths buffer the JSON request in memory.

## Terminal Viewer

The optional OpenTUI terminal viewer ([`@howaboua/comms-viewer`](../viewer)) talks to the same Comms HTTP server and requires Bun >=1.4.0 or Node >=26.4.0. The built-in Web UI served by `agent-comms serve` requires only Node.js 22.19+ and a browser.
