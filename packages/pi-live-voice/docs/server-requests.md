# Starting browser control from another process

`@howaboua/pi-live-voice` runs a single unified session-owned LAN HTTPS/WSS server (`lan.port`, default `43120`, TLS certificate in `<agentDir>/lan-voice/`) shared by OpenAI, Grok, and Gemini.

`/live-voice server ensure [UUID] [openai|grok|gemini]` starts the unified LAN listener if stopped and leaves an existing idle listener untouched. `/live-voice server status [UUID] [openai|grok|gemini]` reports its current state without starting it or loading any voice provider. Bare `/live-voice server` toggles browser control for the active provider.

`/live-voice server connect <browser-route> <UUID-v4-request-id> [server-url] [openai|grok|gemini]` ensures the listener, opens a voice tab on the selected Pi Browser route (`@howaboua/pi-browser`), and starts voice once. Use `local` for this machine's browser or an explicitly configured remote route. It reports success only after the page acknowledges listening with the browser microphone connected.

When `[openai|grok|gemini]` is omitted, the command targets the effective active provider from `pi-live-voice.json` (plus any trusted `.pi/pi-live-voice.json` override). Passing an explicit provider targets that provider without mutating the user's saved default provider:

- Read-only `status` never loads, switches, or disposes a voice provider.
- `ensure` refuses cleanly with an error receipt if a voice call or dictation is currently active on the *other* provider (it never clobbers an active call).
- `connect` refuses cleanly with an error receipt if any voice call or attached browser audio is already active. Repeating its request ID during the current Pi runtime replays the original receipt without another browser action.

The default URL uses this server's hostname for remote browsers. Local browsers prefer a returned `localhost` URL, falling back to the server hostname. An explicit URL must appear in the running listener's URLs. Remote browsers cannot use loopback URLs.

## Machine-readable receipts

Append a fresh UUID v4 to write an atomic private receipt to `<agentDir>/runtime/voice-requests/<requestId>.json` (mode `0600` on POSIX):

```text
/live-voice server ensure 78246126-915c-4be7-a8b1-2a7a033aa902 openai
/live-voice server ensure 15392952-2207-46d9-b005-5622866918c6 grok
/live-voice server status 4a1b9302-81c4-4a2b-9d1a-95c8c7f6f901
```

```json
{
	"version": 1,
	"requestId": "78246126-915c-4be7-a8b1-2a7a033aa902",
	"action": "ensure",
	"sessionId": "the-current-pi-session-id",
	"terminalId": "t1",
	"provider": "openai",
	"status": "running",
	"running": true,
	"urls": ["https://host:43120"],
	"browserAttached": false
}
```

- `provider` is `"openai"`, `"grok"`, or `"gemini"`.
- `status` is `"running"`, `"stopped"`, or `"error"`. Failures add an `error` string, while `running` and `urls` describe the actual listener.
- `terminalId` is the inherited `HC_TERMINAL_ID`, or `null` outside Core.
- `browserAttached` means an open browser audio WebSocket, not necessarily a connected voice session.
- Connect receipts use `action: "connect"` and add `browserRoute`, `browserStatus` (`listening`, `error`, or `timeout`), plus `browserUrl`, `browserRefId`, and `browserError` when available.

Callers must supply a fresh UUID v4, verify `requestId`, `sessionId`, `terminalId`, and `provider`, then delete the receipt. Receipts are point-in-time snapshots, not live status files.

## Sending commands via Core

Commands submitted as terminal input require an empty editor and the intended Pi session. For a direct call to a Core endpoint, use `terminal.send` with `caller: null`:

```json
{
	"jsonrpc": "2.0",
	"id": 1,
	"method": "terminal.send",
	"params": {
		"terminal": "t1",
		"caller": null,
		"text": "/live-voice server connect laptop 78246126-915c-4be7-a8b1-2a7a033aa902 openai"
	}
}
```
