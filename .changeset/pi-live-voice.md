---
"@howaboua/pi-live-voice": patch
---

Added unified realtime voice, dictation, custom voice tools, and LAN remote control for Pi under `/live-voice`, replacing `@howaboua/pi-gippity-control` and `@howaboua/pi-grok-realtime`.

- Supports OpenAI, Grok, and Gemini with lazy provider loading. Gemini uses Google AI Studio API keys for Gemini 4 Live calls with automatic reconnection and Gemini 3.5 Transcribe Live dictation. Use Google's default voice or enter a preset voice name or ID.
- All providers share one LAN HTTPS/WSS browser server (`/live-voice server`), `/live-voice` settings and shortcuts, session voice handoff, and headless host settings. Use `@howaboua/pi-live-voice/tools` for custom voice tools and the `remote-app` and `lan-service` exports for browser integrations.
- Seeds initial global defaults read-only from existing `pi-gippity-control.json`, `grok-realtime.json`, or `pi-codex-conversion.json` (`voice`) files when `pi-live-voice.json` does not yet exist, and supports trust-gated `.pi/pi-live-voice.json` (and legacy `.pi/pi-codex-conversion.json` `voice`) project overrides.
- Pi session totals include usage reported by voice context and task preparation models, OpenAI Realtime responses, and token-metered OpenAI transcription. Voice does not estimate audio costs or count delegated Pi turns twice.
