---
"@howaboua/pi-codex-conversion": patch
---

- Use empty calls for tool discovery, including `notebook({})` and `tools.notebook()` for Notebook controls. The string `help` is no longer converted, and Notebook no longer accepts `action: "help"`.
- Let command-backed custom tools opt into empty-call discovery with `discovery = "empty"`.
- Encourage optimistic, resourceful follow-through and more distinctive names for persistent `exec` bindings.
- Stop your own persistent shell processes with `write_stdin({ session_id, terminate: true })`, with or without a TTY. Shell exits are still reported automatically.
- Clarify unavailable-cell errors when a shell process ID may have been passed to `wait`.
- Show nested tool errors without marking them successful or hiding their cause.
