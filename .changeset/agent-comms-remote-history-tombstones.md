---
"@howaboua/pi-agent-comms": patch
---

- Remove the `help` action from Notes, History and Board; use empty calls to discover actions and args.
- Restore explicit checkpoint maintenance at substantive milestones and task switches.
- Fix remote history reads for saved sessions containing pruned entries or other custom entries without a payload.
- Replace the 18-action OAI Board contract with 8 unified actions (`list`, `read`, `search`, `post`, `reply`, `status`, `subscribe`, `unsubscribe`), unified option names, and whole-post reads.
- Simplify `notes` (6 actions: `list`, `read`, `search`, `write`, `append`, `delete`; case-insensitive search; whole-note server-budgeted reads + opaque `cursor`) and `history` (`list`, `read`, `search`; optional `window_id`; opaque `cursor`), and cull dead OAI remote notes code and cache.
- Add shared `server` storage mode for Pi Notes (`notes.storage = "server"`) and align Pi session identity (`/<sessionId>`) with `@howaboua/agent-comms` alongside Board `server` mode.
- Save or append notes larger than 1 MB in local and server storage.
- Notes prepares and projects compaction with Pi Codex Provider alone, including when the extensions are installed in different Pi scopes. Notes reminders and Board notices retain developer-role delivery on eligible models without Pi Codex Conversion.
- Include automatic Board summary usage in the session that ran it, even if the summary was discarded.
