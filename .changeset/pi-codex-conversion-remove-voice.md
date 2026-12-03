---
"@howaboua/pi-codex-conversion": minor
---

- **Breaking**: Codex transport, OpenAI controls, usage and native Codex V2 compaction moved to `@howaboua/pi-codex-provider`. Install it before resuming a session that needs an encrypted Codex V2 checkpoint. Use `/codex-provider` for provider settings. Tools, prompts and execution modes stay in `@howaboua/pi-codex-conversion`.
- **Breaking**: Removed built-in voice, dictation, LAN remote control, `./realtime-voice`, and `./host-settings` exports. Install `@howaboua/pi-live-voice` or update `@howaboua/pi-extensions` or `@howaboua/pi-stuff`. Use `/live-voice`. Existing `voice` keys in `pi-codex-conversion.json` are ignored.
- MCP tools in Code, VM Code and TS Notebook are grouped by server instead of exposed as individual bindings. For example, `tools.mcp__github()` lists its tools, `{tool}` shows a contract and `{tool, args}` calls it. Pi's server summaries appear alongside the bindings.
- The toolkit defaults to all providers. Saved scope settings and model rules still apply.
- Classify inputs and generate images in Code, VM Code and TS Notebook with `tools.models`. An empty call shows both actions and their available model IDs.
- `view_image` can describe images for text-only models using any vision model selected in Global → Tools via Pi's model registry. A selected model requires global fallback consent before projects can enable it.
- Vision fallback usage is included in Pi's session totals, including when called from Code, VM Code or TS Notebook.
- Current time reminders work across all providers without breaking prompt cache; developer-message helpers keep their developer role and conversation order on compatible Responses routes without Pi Codex Provider.
- Auto reasoning (`change_reasoning`) is gated to models that support cache-preserving mid-conversation effort changes (Claude 5+ and GPT-6+ on supported providers).
- Tool discovery uses empty calls, including `notebook({})` and `tools.notebook()` for Notebook controls. The string `help` is no longer converted, and Notebook no longer accepts `action: "help"`.
- Command-backed custom tools can opt into empty-call discovery with `discovery = "empty"`.
- Tool guidance encourages optimistic, resourceful follow-through and distinctive names for persistent `exec` bindings.
- Stop your own persistent shell processes with `write_stdin({ session_id, terminate: true })`, with or without a TTY. Shell exits are still reported automatically.
- Unavailable-cell errors identify when a shell process ID may have been passed to `wait`.
- Nested tool errors retain their failure status and cause.
- Updated settings links to the renamed GitHub repository.
