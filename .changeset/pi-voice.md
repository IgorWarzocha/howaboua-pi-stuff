---
"@howaboua/pi-voice": patch
---

Added unified realtime voice, dictation, custom voice tools, and LAN remote control for Pi under `/voice`, replacing `@howaboua/pi-gippity-control` and `@howaboua/pi-grok-realtime`.

- Supports OpenAI (Codex Live OAuth and OpenAI Realtime API) and Grok providers with lazy provider loading so only the selected provider loads at runtime.
- Includes one unified LAN HTTPS/WSS browser server (`/voice server`) serving both OpenAI and Grok, local audio helpers (`pi-codex-voice` and `grok-audio`), `/voice` tabbed settings, customizable shortcuts, voice handoff across sessions, custom voice tool registration (`@howaboua/pi-voice/tools`), browser miniapp/LAN-service APIs (`@howaboua/pi-voice/remote-app`, `@howaboua/pi-voice/lan-service`), and headless host settings (`@howaboua/pi-voice/host-settings`).
- Seeds initial global defaults read-only from existing `pi-gippity-control.json`, `grok-realtime.json`, or `pi-codex-conversion.json` (`voice`) files when `pi-voice.json` does not yet exist, and supports trust-gated `.pi/pi-voice.json` (and legacy `.pi/pi-codex-conversion.json` `voice`) project overrides.
