# `@howaboua/pi-voice`

Unified realtime voice, dictation, and LAN browser remote control for Pi, supporting **OpenAI** (Codex Live, GPT Live 1.1, GPT-Realtime-2.1) and **Grok** (xAI realtime voice & STT) behind one `/voice` command and a single lazy-loaded extension shell.

## Installation

```bash
pi install npm:@howaboua/pi-voice
```

Then run `/reload` inside Pi.

## Architecture & Lazy Loading

`@howaboua/pi-voice` registers only a thin shell at Pi startup:

- Reads `<agentDir>/pi-voice.json` once synchronously to register your configured shortcuts.
- Registers `/voice`, lightweight entry/message renderers (including legacy `gippity-*`, `grok-realtime-*`, and `codex-*` session entries), context message filtering, and EventBus shims (`active-voice`, `voice-handoff`, `realtime-voice-prompt`, `remote-app`, `lan-service`).
- **Never** eagerly imports `ws`, `undici`, `proxy-from-env`, `selfsigned`, `@earendil-works/pi-ai`, provider runtimes, or the settings modal.
- Loads at most **one** provider runtime (`openai` or `grok`) at a time on first invocation. Switching providers disposes the previous runtime before loading the new one.

## Commands

| Command | Action |
| --- | --- |
| `/voice` | Open the tabbed settings TUI modal (`Voice`, `Context`, `LAN / Tools`, `Shortcuts`, `Help`) |
| `/voice provider [openai\|grok]` | Show or switch the active voice provider |
| `/voice local` (alias: `realtime`) | Start a local microphone/speaker voice call |
| `/voice dictate` (alias: `dictation`) | Start/finish speech-to-text dictation into the Pi editor |
| `/voice cancel` | Discard active dictation |
| `/voice mute` | Toggle microphone mute during an active call |
| `/voice stop` | Stop active voice call, dictation, and LAN browser server |
| `/voice server` | Toggle the session-owned LAN HTTPS browser control server |
| `/voice server ensure [UUID] [openai\|grok]` | Ensure the LAN server is running (writes private JSON receipt when UUID is supplied) |
| `/voice server status [UUID] [openai\|grok]` | Report LAN server status without starting it |
| `/voice server connect <route> <UUID> [url] [openai\|grok]` | Ensure server and start browser voice via `@howaboua/pi-browser` |
| `/voice setup` | Launch the audio setup helper turn (OpenAI provider) |
| `/voice create` | Build a custom static LAN web app against `/api/discovery` (OpenAI provider) |

## Default Shortcuts

Configured in `<agentDir>/pi-voice.json` (run `/reload` after changing):

- **Voice call**: `ctrl+alt+space`
- **Dictation**: `ctrl+alt+d` (`push` hold-to-talk or `toggle`)
- **Mute**: `ctrl+alt+m`
- **LAN server**: `ctrl+alt+g`

Set any shortcut to `""` to disable it.

## Providers

### OpenAI (`provider: "openai"`)

- **Models**: `codex-live-1.1` (OAuth via `openai-codex`), `api-live-1.1`, `realtime-2.1`, `realtime-2.1-mini` (API key via configured `apiProvider`, default `openai`).
- **Dictation**: OpenAI Realtime transcription (`gpt-4o-mini-transcribe`) via `openai-codex` OAuth.
- **LAN Remote & Mini-Apps**: Session-owned HTTPS/WSS server (default port `43120`, TLS cert in `<agentDir>/lan-voice/`) with bundled PWA UI, custom static web apps (`/voice create`), `GippityRemote` browser SDK (`/_gippity/client.js`), Pi/Context JSON-RPC, and companion mini-app hosting (`/_gippity/apps/<id>/`, used by `@howaboua/pi-pet`).
- **System prompt**: `<agentDir>/REALTIME-SYSTEM-PROMPT.md` + optional `<cwd>/.pi/REALTIME-SYSTEM-PROMPT.md`.
- **Handoff transport**: `webrtc`.

### Grok (`provider: "grok"`)

- **Access**: Pi's active `xai` OAuth login or API key (`access: "oauth" | "api_key"`).
- **Models & Voices**: `grok-voice-latest`, `grok-voice-think-fast-2.0`, 28 preset voices + custom IDs, alternate voice for handoff, speech speed, quiet-mode follow-up (`silenceSeconds`), language, reasoning (`high`/`none`), and optional xAI native web search.
- **Dictation**: Streaming xAI STT (`wss://api.x.ai/v1/stt`) with live partial preview widget and `/voice cancel`.
- **LAN Browser UI**: Session-owned HTTPS/WSS server (default port `43121`, TLS cert in `<agentDir>/grok-lan/`).
- **System prompt**: `<agentDir>/GROK-REALTIME-SYSTEM-PROMPT.md` + optional `<cwd>/.pi/GROK-REALTIME-SYSTEM-PROMPT.md`.
- **Handoff transport**: `pcm24`.

## Public Extension APIs

- `@howaboua/pi-voice/tools`: `registerVoiceTool(pi, def)` (plus `registerGrokTool` and `registerGippityVoiceTool` aliases) for local voice tools built with `@earendil-works/pi-schema`. See [docs/tools.md](./docs/tools.md).
- `@howaboua/pi-voice/realtime-voice`: `reportRealtimeVoicePrompt`, `parseRealtimeVoicePrompt`, `REALTIME_VOICE_PROMPT_CHANNEL`, `MAX_REALTIME_VOICE_PROMPT_BYTES`.
- `@howaboua/pi-voice/remote-app`: `registerVoiceRemoteApp` (alias `registerGippityRemoteApp`) for hosting companion browser mini-apps on the LAN server.
- `@howaboua/pi-voice/lan-service`: `ensureVoiceLan` (alias `ensureGippityLan`) to ensure the OpenAI LAN server is running for companion extensions.
- `@howaboua/pi-voice/host-settings`: Bundled Node API (`dist/host-settings.js`) for reading and patching global voice settings outside Pi.

See [docs/server-requests.md](./docs/server-requests.md) for machine-readable `/voice server` receipts and external launcher integration.
