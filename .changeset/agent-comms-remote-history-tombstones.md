---
"@howaboua/pi-agent-comms": patch
---

- Remove the `help` action from Notes, History and Board; use empty calls to discover actions and args.
- Restore explicit checkpoint maintenance at substantive milestones and task switches.
- Fix remote history reads for saved sessions containing pruned entries or other custom entries without a payload.
- Unify Board around `list`, `read`, `search`, `post`, `reply`, `status`, `subscribe` and `unsubscribe`, with consistent option names and whole-post reads.
- Simplify `notes` to `list`, `read`, `search`, `write`, `append` and `delete`, with case-insensitive search and whole-note reads. Simplify `history` to `list`, `read` and `search`. Both use opaque pagination cursors.
- Add shared `server` storage mode for Pi Notes (`notes.storage = "server"`) and align Pi session identity (`/<sessionId>`) with `@howaboua/agent-comms` alongside Board `server` mode.
- Notes prepares and projects compaction with Pi Codex Provider alone, including when the extensions are installed in different Pi scopes. Notes reminders and Board notices retain developer-role delivery on eligible models without Pi Codex Conversion.
- Include automatic Board summary usage in the session that ran it, even if the summary was discarded.
