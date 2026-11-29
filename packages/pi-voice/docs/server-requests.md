# Starting browser control from another process

`/voice server ensure [UUID] [openai|grok]` starts the LAN listener if stopped and leaves an existing listener untouched. `/voice server status [UUID] [openai|grok]` reports its current state without starting it. Both serialize behind earlier server operations. Bare `/voice server` toggles browser control for the active provider.

`/voice server connect <browser-route> <UUID-v4-request-id> [server-url] [openai|grok]` ensures the listener, opens a voice tab on the selected Pi Browser route (`@howaboua/pi-browser`), and starts voice once. Use `local` for this machine's browser or an explicitly configured remote route. It reports success only after the page acknowledges listening with the browser microphone connected.

When `[openai|grok]` is omitted, the command uses the configured active provider in `pi-voice.json`. Passing an explicit provider targets that provider directly without mutating the user's saved default provider (disposing the other provider's runtime first if it was loaded).

The default URL uses this server's hostname for remote browsers. Local browsers prefer a returned `localhost` URL, falling back to the server hostname. An explicit URL must appear in the running listener's URLs. Remote browsers cannot use loopback URLs.

Connect refuses to replace an active call or attached browser. Repeating its request ID during the current Pi runtime replays the original receipt without another browser action.

## Machine-readable receipts

Append a fresh UUID v4 to write an atomic private receipt to `<agentDir>/runtime/voice-requests/<requestId>.json` (mode `0600` on POSIX):

```text
/voice server ensure 78246126-915c-4be7-a8b1-2a7a033aa902 openai
/voice server ensure 15392952-2207-46d9-b005-5622866918c6 grok
/voice server status 4a1b9302-81c4-4a2b-9d1a-95c8c7f6f901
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

- `provider` is `"openai"` or `"grok"`.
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
		"text": "/voice server connect laptop 78246126-915c-4be7-a8b1-2a7a033aa902 openai"
	}
}
```
