---
"@howaboua/pi-voice": patch
---

Added unified realtime voice, dictation, custom voice tools, and LAN remote control for Pi under `/voice`, replacing `@howaboua/pi-gippity-control` and `@howaboua/pi-grok-realtime`.

- Supports OpenAI (Codex Live OAuth and OpenAI Realtime API) and Grok providers with lazy provider loading so only the selected provider loads at runtime.
- Includes local audio helpers (`pi-codex-voice` and `grok-audio`), browser LAN UI, `/voice` tabbed settings, customizable shortcuts, voice handoff across sessions, custom voice tool registration via `@howaboua/pi-voice/tools`, browser miniapp/LAN-service APIs (`@howaboua/pi-voice/remote-app`, `@howaboua/pi-voice/lan-service`), and headless host settings (`@howaboua/pi-voice/host-settings`).
