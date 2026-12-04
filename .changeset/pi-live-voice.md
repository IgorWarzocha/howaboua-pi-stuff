---
"@howaboua/pi-live-voice": patch
---

Added unified realtime voice, dictation, custom voice tools, and LAN remote control for Pi under `/live-voice`, replacing `@howaboua/pi-gippity-control` and `@howaboua/pi-grok-realtime`.

- Supports OpenAI, Grok, and Gemini with lazy provider loading. Gemini uses Google AI Studio API keys for Gemini 4 Live calls with automatic reconnection and Gemini 3.5 Transcribe Live dictation. Use Google's default voice or enter a preset voice name or ID.
- All providers share one LAN HTTPS/WSS browser server (`/live-voice server`), `/live-voice` settings and shortcuts, session voice handoff, and headless host settings. Use `@howaboua/pi-live-voice/tools` for custom voice tools and the `remote-app` and `lan-service` exports for browser integrations.
- The bundled browser app and its install metadata now use the Pi Live Voice name. Existing custom apps keep the same browser SDK and routes.
- Seeds initial global defaults read-only from existing `pi-gippity-control.json`, `grok-realtime.json`, or `pi-codex-conversion.json` (`voice`) files when `pi-live-voice.json` does not yet exist, and supports trust-gated `.pi/pi-live-voice.json` (and legacy `.pi/pi-codex-conversion.json` `voice`) project overrides.
- Pi session totals include usage reported by voice context and task preparation models, OpenAI Realtime responses, and token-metered OpenAI transcription. Voice does not estimate audio costs or count delegated Pi turns twice.
- Choose any Pi text model for voice context across OpenAI, Grok, and Gemini, and for task rewriting in Codex Live and GPT Live. Enter an exact `provider/modelId` to select a model that is not in the displayed list. Pi still runs delegated work on its active model.
- Gemini voice and dictation use the Google AI Studio key saved with `/login google` when no environment key is set.
- Browser playback preserves audio bursts instead of clipping them to a quarter second. Grok waits for the farewell to finish. Failed Grok and Gemini starts no longer add context summaries to the conversation.
- Gemini settings link to voice auditions and support a language or accent code, thinking level, interruption, turn coverage, and automatic or manual turn detection. In manual mode, unmute to speak and mute to submit your turn.
- Gemini settings show Google's documented defaults, including the Zephyr voice. Queued Pi updates wait for Gemini's current turn. If you interrupt, those updates stay in context without starting another spoken reply over you.
- Gemini can hang up when you say you're done. It plays its goodbye before disconnecting.
- Gemini uses your existing realtime voice instructions. Pi summaries and routine progress reach Gemini during the conversation without triggering speech. Completed replies update what Gemini knows, and queued announcements collapse to the latest outcome. Browser playback no longer stalls on short audio tails after a gap.
