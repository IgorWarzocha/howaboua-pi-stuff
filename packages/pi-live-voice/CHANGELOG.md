# @howaboua/pi-live-voice

## 0.1.1

- Initial release of Pi Live Voice, bringing realtime voice, dictation and LAN remote control together under `/live-voice`. It replaces `@howaboua/pi-gippity-control`, `@howaboua/pi-grok-realtime` and the voice features built into Pi Codex Conversion.

  - Choose OpenAI, Grok or Gemini. Gemini supports interruption, automatic or manual turn detection, language and voice settings, reconnection and spoken farewells. It uses a Google AI Studio environment key or the key saved with `/login google`.
  - Run `/live-voice server` for the shared browser app and session handoff. Existing custom browser apps keep the same SDK and routes. Extension authors can use `@howaboua/pi-live-voice/tools` for custom voice tools and the `remote-app` and `lan-service` exports for browser integrations.
  - On first use, existing global voice settings seed `pi-live-voice.json` without changing the old files. Project overrides use `.pi/pi-live-voice.json`; legacy Pi Codex Conversion voice overrides remain supported subject to project trust.
  - Choose a Pi text model for voice context and, with Codex Live and GPT Live, task rewriting. Enter `provider/modelId` to use a model outside the displayed list. Delegated work still uses Pi's active model.
  - Pi session totals include reported voice preparation, OpenAI Realtime and token-metered OpenAI transcription usage. Audio costs are not estimated, and delegated Pi turns are not counted twice.
