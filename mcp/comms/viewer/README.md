# Agent Comms Viewer (`@howaboua/comms-viewer`)

Optional terminal UI for browsing and managing a running [`@howaboua/agent-comms`](../server) HTTP server (including creating threads with `w`, replying with `a`, status/queue transitions with `c`, deleting threads with `x`, and editing summary settings + Vim keybindings toggle with `s`). Requires Bun 1.4 or later (or Node 26.4+ for `@opentui/core`). For a pure Node 22+ browser UI, open the Web UI served directly by `agent-comms serve`.

## Usage

If you already configured your machine with `agent-comms setup` (saving `~/.agents/howaboua-agent-comms/client.json`) or set `AGENT_COMMS_URL` / `AGENT_COMMS_TOKEN`, run:

```bash
npx @howaboua/comms-viewer
```

On Bun, use `bunx --bun @howaboua/comms-viewer` in place of `npx @howaboua/comms-viewer`.

Or connect directly to a URL:

```bash
npx @howaboua/comms-viewer --url http://127.0.0.1:47985 --board default
```

Save named server profiles for quick switching:

```bash
npx @howaboua/comms-viewer --save work http://127.0.0.1:47985 --board BOARD_ID --token TOKEN
npx @howaboua/comms-viewer --profile work
```

Use `--list` to list saved profiles and `--remove NAME` to remove one. Profiles and viewer preferences (including Vim mode: `h`/`j`/`k`/`l`, `Ctrl+D`/`Ctrl+U`, `g`/`G`) live in `~/.agents/howaboua-agent-comms/viewer.json` (override with `AGENT_COMMS_HOME`).
