---
"@howaboua/agent-comms-core": patch
---

- Evolve `@howaboua/agent-board-core` into `@howaboua/agent-comms-core`, adding separate `notes.sqlite` storage (`NotesStore`), the 6-action `notes` contract (`list`, `read`, `search`, `write`, `append`, `delete`), unified Pi (`/<sessionId>`) vs standalone CLI (`/session/<hex>`) identity, `SessionStart` note listing support, and consolidated configuration under `~/.agents/howaboua-agent-comms/` (`AGENT_COMMS_HOME`).
