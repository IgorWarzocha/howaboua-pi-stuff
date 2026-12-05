# `@howaboua/pi-live-voice`

Talk to Pi or dictate into its editor using **OpenAI**, **Grok**, or **Gemini**. Use a local microphone or open the LAN remote in a browser.

## Installation

```bash
pi install npm:@howaboua/pi-live-voice
```

Then run `/reload` inside Pi and open `/live-voice`. Earendil's Pi Voice uses its own `/voice` command and can stay installed.

## Architecture & Lazy Loading

`@howaboua/pi-live-voice` registers only a thin shell at Pi startup:

- Reads `<agentDir>/pi-live-voice.json` once synchronously to register your configured shortcuts (automatically seeding in-memory from legacy `pi-gippity-control.json`, `grok-realtime.json`, or `pi-codex-conversion.json` on first run when `pi-live-voice.json` does not exist yet).
- Registers `/live-voice`, lightweight entry/message renderers (including legacy `gippity-*`, `grok-realtime-*`, and `codex-*` session entries), context message filtering, and EventBus shims (`active-voice`, `voice-handoff`, `realtime-voice-prompt`, `remote-app`, `lan-service`).
- **Never** eagerly imports `ws`, `undici`, `proxy-from-env`, `selfsigned`, `@earendil-works/pi-ai`, `src/shared/**`, `src/lan/**`, `src/providers/**`, or `src/settings/**`.
- Loads at most **one** provider runtime at a time on first use. Starting the LAN server for `pi-pet`, RPC, or draft editing loads no voice provider until a browser or companion starts voice or dictation.

## Configuration & Migration

- **Global config**: `<agentDir>/pi-live-voice.json` (atomic `0600` writes), containing `provider`, `shortcuts`, `lan` (`port`, `customWebApp`, `customWebAppPath`), `openai`, `grok`, and `gemini`.
- **Legacy first-run seeding**: When `pi-live-voice.json` is absent, existing settings from `pi-gippity-control.json`, `pi-codex-conversion.json` (`voice`), and `grok-realtime.json` are read as a non-destructive fallback and persisted to `pi-live-voice.json` on the first explicit save. Legacy files are never modified.
- **Per-project overrides**: In trusted projects, `<cwd>/.pi/pi-live-voice.json` can override `provider`, `lan`, and provider settings. If that file is absent, Pi reads the legacy `voice` section from `<cwd>/.pi/pi-codex-conversion.json`. Shortcuts, OpenAI audio setup completion, and custom helper paths stay global.

If you ran an earlier source checkout of this extension, copy your settings from its `pi-voice.json` to `pi-live-voice.json` in the same directory before opening settings. Do this only for files you know were created for this extension, including any project overrides. Pi Live Voice does not read or write Earendil's `pi-voice.json`.

## Commands

| Command | Action |
| --- | --- |
| `/live-voice` | Open the tabbed settings TUI modal (`Voice`, `Context`, `LAN / Tools`, `Shortcuts`, `Help`) |
| `/live-voice provider [openai\|grok\|gemini]` | Show or switch the active voice provider |
| `/live-voice local` (alias: `realtime`) | Start a local microphone/speaker voice call |
| `/live-voice dictate` (alias: `dictation`) | Start/finish speech-to-text dictation into the Pi editor |
| `/live-voice cancel` | Discard active dictation |
| `/live-voice mute` | Toggle microphone mute during an active call |
| `/live-voice stop` | Stop active voice call, dictation, and LAN browser server |
| `/live-voice server` | Toggle the session-owned unified LAN HTTPS browser control server |
| `/live-voice server ensure [UUID] [openai\|grok\|gemini]` | Ensure the unified LAN server is running (writes private JSON receipt when UUID is supplied) |
| `/live-voice server status [UUID] [openai\|grok\|gemini]` | Report LAN server status without starting it or loading any provider |
| `/live-voice server connect <route> <UUID> [url] [openai\|grok\|gemini]` | Ensure server and start browser voice via `@howaboua/pi-browser` |
| `/live-voice setup` | Launch the audio setup helper turn (OpenAI provider) |
| `/live-voice create` | Build a custom static LAN web app against `/api/discovery` |

## Default Shortcuts

Configured in `<agentDir>/pi-live-voice.json` (run `/reload` after changing):

- **Voice call**: `ctrl+alt+space`
- **Dictation**: `ctrl+alt+d` (`push` hold-to-talk or `toggle`)
- **Mute**: `ctrl+alt+m`
- **LAN server**: `ctrl+alt+g`

Set any shortcut to `""` to disable it.

## Unified LAN Browser Remote

All providers share one session-owned HTTPS/WSS server (`lan.port`, default `43120`, TLS certificate cached in `<agentDir>/lan-voice/`):

- Bundled PWA UI with voice/dictation controls, live dictation partial preview, cancel dictation, browser-local **Silence speaker**, paused-audio **Resume audio**, quiet-mic indicator, synced multi-client draft composer, and in-browser provider/settings switching (`GET`/`POST /api/settings`).
- Custom static web app hosting (`lan.customWebApp` / `lan.customWebAppPath`, `/live-voice create`), `GippityRemote` browser SDK (`/_gippity/client.js`), `/api/discovery`, SSE `/api/events`, Pi/Context JSON-RPC (`/api/rpc`), and companion extension mini-apps (`/_gippity/apps/<id>/`, used by `@howaboua/pi-pet`).

## Providers

### OpenAI (`provider: "openai"`)

- **Models**: `codex-live-1.1` (OAuth via `openai-codex`), `api-live-1.1`, `realtime-2.1`, `realtime-2.1-mini` (API key via configured `apiProvider`, default `openai`).
- **Dictation**: OpenAI Realtime transcription (`gpt-4o-mini-transcribe`) via `openai-codex` OAuth.
- **System prompt**: `<agentDir>/REALTIME-SYSTEM-PROMPT.md` + optional `<cwd>/.pi/REALTIME-SYSTEM-PROMPT.md`.
- **Handoff transport**: `webrtc`.

### Grok (`provider: "grok"`)

- **Access**: Pi's active `xai` OAuth login or API key (`access: "oauth" | "api_key"`).
- **Models & Voices**: `grok-voice-latest`, `grok-voice-think-fast-2.0`, 28 preset voices + custom IDs, alternate voice for handoff, speech speed, quiet-mode follow-up (`silenceSeconds`), language, reasoning (`high`/`none`), and optional xAI native web search.
- **Dictation**: Streaming xAI STT (`wss://api.x.ai/v1/stt`) with live partial preview widget and `/live-voice cancel`.
- **System prompt**: `<agentDir>/GROK-REALTIME-SYSTEM-PROMPT.md` + optional `<cwd>/.pi/GROK-REALTIME-SYSTEM-PROMPT.md`.
- **Handoff transport**: `pcm24`.

### Gemini (`provider: "gemini"`)

Save a [Google AI Studio API key](https://aistudio.google.com/app/apikey) in Pi with `/login google`, then run `/live-voice provider gemini`. On the Pi host, `GOOGLE_API_KEY` takes precedence over `GEMINI_API_KEY`, and either overrides the saved key. Google OAuth and Vertex AI credentials are not supported. Browser clients use the Pi host's connection and never receive the key.

- **Conversation**: `gemini-4-live`, with Pi task delegation and custom voice tools. The Context tab lets you choose any Pi text model for the startup summary or turn it off.
- **Voice**: Listen to presets in [Google AI Studio](https://aistudio.google.com/live?model=gemini-4-live), then paste the preset's [voice ID](https://aistudio.google.com/api-reference/voices) into **Preset voice ID**. Leave it blank for Google's default. For a language or accent, paste a [BCP-47 code](https://aistudio.google.com/docs/live-api/capabilities#supported-languages) such as `pt-BR`, or leave it blank for automatic selection.
- **Turn taking**: Set thinking level, interruption, turn coverage, and automatic detection sensitivity and timing for the next call. In manual mode, unmute to speak and mute to submit the turn.
- **Dictation**: `gemini-3.5-transcribe-live`. Preview appears as you speak. Finish inserts finalized text into the draft without sending it.
- **Audio**: Local calls and dictation use the default system devices. The LAN browser uses its own devices.
- **Handoff**: Grok and Gemini share the `pcm24` transport. The microphone and speaker stay on the source device. A PCM handoff uses Gemini in the destination Pi session if Gemini is selected there, otherwise Grok.
- **Call continuity**: Pi reconnects when Google rotates a Live connection. If Google cannot resume the session, Pi starts a new connection with recent context. Pi warns when recent speech or updates may have been missed, without replaying them. Dictation does not reconnect.

## Pi session usage

Pi includes usage reported by voice context summaries and task preparation. OpenAI Realtime also adds token counts from `response.done` and token-metered transcription completions, with no cost estimate. Duration-based usage and other providers' live audio usage are not included. Work delegated to Pi is counted by Pi as usual.

## Public Extension APIs

- `@howaboua/pi-live-voice/tools`: `registerVoiceTool(pi, def)` (plus `registerGrokTool` and `registerGippityVoiceTool` aliases) for local voice tools built with `@earendil-works/pi-schema`. See [docs/tools.md](./docs/tools.md).
- `@howaboua/pi-live-voice/realtime-voice`: `reportRealtimeVoicePrompt`, `parseRealtimeVoicePrompt`, `REALTIME_VOICE_PROMPT_CHANNEL`, `MAX_REALTIME_VOICE_PROMPT_BYTES`.
- `@howaboua/pi-live-voice/remote-app`: `registerVoiceRemoteApp` (alias `registerGippityRemoteApp`) for hosting companion browser mini-apps on the LAN server.
- `@howaboua/pi-live-voice/lan-service`: `ensureVoiceLan` (alias `ensureGippityLan`) to ensure the unified LAN server is running for companion extensions.
- `@howaboua/pi-live-voice/host-settings`: Bundled Node API (`dist/host-settings.js`) for reading and patching global voice settings outside Pi.

See [docs/server-requests.md](./docs/server-requests.md) for machine-readable `/live-voice server` receipts and external launcher integration.
