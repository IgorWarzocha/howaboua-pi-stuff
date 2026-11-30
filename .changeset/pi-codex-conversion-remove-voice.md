---
"@howaboua/pi-codex-conversion": minor
---

- **Breaking**: Removed built-in voice, dictation, LAN remote control, `./realtime-voice`, and `./host-settings` exports from `@howaboua/pi-codex-conversion`. Install `@howaboua/pi-live-voice` (or update `@howaboua/pi-extensions` / `@howaboua/pi-stuff`) and use `/live-voice` instead; existing `voice` keys in `pi-codex-conversion.json` are safely ignored.
- Added the `pi-codex-conversion:native-compaction-summary:v1` service hook on `./compaction` so external extensions can summarize sessions with opaque Codex V2 compaction checkpoints.
