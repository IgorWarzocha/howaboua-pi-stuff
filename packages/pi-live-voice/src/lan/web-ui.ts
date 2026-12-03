import type { Theme } from "@earendil-works/pi-coding-agent";
import { LAN_VOICE_BROWSER_SCRIPT } from "./browser-script.ts";
import { LAN_VOICE_BROWSER_SETTINGS_SCRIPT } from "./browser-settings-script.ts";
import { LAN_REMOTE_CLIENT_PATH } from "./discovery.ts";
import { resolveLanVoiceWebTheme } from "./theme.ts";

export function createLanVoiceWebUi(piTheme: Theme): string {
	const theme = resolveLanVoiceWebTheme(piTheme);
	return String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="${theme.pageColor}">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="GipPity">
  <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
  <link rel="manifest" href="/manifest.webmanifest">
  <title>GipPity remote control</title>
  <style>
    :root { ${theme.variables}; color-scheme:${theme.colorScheme}; font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:var(--pi-user-message-bg); color:var(--pi-text); }
    * { box-sizing:border-box; }
    body { margin:0; min-height:100svh; display:flex; padding:max(20px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left)); background:var(--pi-user-message-bg); }
    main { width:min(100%,440px); margin:auto; display:grid; gap:24px; }
    .app-header { display:flex; align-items:center; justify-content:space-between; gap:16px; }
    .brand { display:grid; gap:3px; }
    h1 { margin:0; font:650 clamp(27px,8vw,34px)/1 ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:-.055em; }
    .brand-accent { color:var(--pi-accent); }
    .tagline { margin:0; color:var(--pi-muted); font-size:12px; letter-spacing:.08em; }
    .connection { display:flex; align-items:center; gap:7px; min-height:24px; color:var(--pi-dim); font-size:12px; white-space:nowrap; }
    .dot { width:7px; height:7px; border-radius:50%; background:var(--pi-dim); }
    .connection.online .dot { background:var(--pi-success); box-shadow:0 0 10px color-mix(in srgb,var(--pi-success) 55%,transparent); }
    .connection.online { color:var(--pi-muted); }
    .voice-control { display:grid; justify-items:center; gap:16px; text-align:center; }
    .modes { display:grid; grid-template-columns:1fr 1fr; gap:4px; width:184px; padding:4px; border:1px solid var(--pi-border-muted); border-radius:12px; background:var(--pi-tool-pending-bg); }
    .modes button { min-height:36px; border:0; border-radius:9px; padding:8px 14px; color:var(--pi-muted); background:transparent; font:650 13px/1 system-ui,sans-serif; cursor:pointer; }
    .modes button[aria-pressed="true"] { color:var(--pi-accent); background:var(--pi-selected-bg); }
    .modes button:disabled { cursor:default; opacity:.65; }
    #voice { position:relative; width:128px; height:128px; border:1px solid var(--pi-border); border-radius:50%; display:grid; place-items:center; cursor:pointer; color:var(--pi-accent); background:var(--pi-selected-bg); box-shadow:0 0 0 5px color-mix(in srgb,var(--pi-border) 9%,transparent); transition:transform 150ms ease,background-color 150ms ease,border-color 150ms ease,box-shadow 150ms ease; }
    #voice::after { content:""; position:absolute; inset:-7px; border:2px solid transparent; border-radius:inherit; pointer-events:none; }
    #voice:active { transform:scale(.98); }
    #voice[aria-pressed="true"][data-mode="conversation"] { color:var(--pi-success); background:var(--pi-tool-success-bg); border-color:var(--pi-success); box-shadow:0 0 0 7px color-mix(in srgb,var(--pi-success) 13%,transparent); }
    #voice[aria-pressed="true"][data-mode="dictation"] { color:var(--pi-warning); border-color:var(--pi-warning); box-shadow:0 0 0 7px color-mix(in srgb,var(--pi-warning) 13%,transparent); }
    #voice[aria-busy="true"]::after { border-top-color:var(--pi-accent); animation:spin 800ms linear infinite; }
    #voice:disabled { cursor:wait; opacity:.65; transform:none; }
    #voice svg { width:42px; height:42px; fill:currentColor; }
    .audio-controls { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; }
    .pill-button { min-height:36px; display:flex; align-items:center; gap:7px; border:1px solid var(--pi-border-muted); border-radius:999px; padding:7px 12px; color:var(--pi-muted); background:var(--pi-tool-pending-bg); font:650 12px/1 system-ui,sans-serif; cursor:pointer; }
    .pill-button[hidden] { display:none; }
    .pill-button[aria-pressed="true"] { color:var(--pi-warning); border-color:var(--pi-warning); background:color-mix(in srgb,var(--pi-warning) 10%,var(--pi-tool-pending-bg)); }
    .pill-button svg { width:15px; height:15px; fill:currentColor; }
    #resume { color:var(--pi-accent); border-color:var(--pi-accent); background:var(--pi-selected-bg); }
    #dictation-preview { margin:0; max-width:100%; padding:8px 12px; border-radius:10px; border:1px solid var(--pi-border-muted); background:var(--pi-tool-pending-bg); color:var(--pi-text); font-size:13px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; }
    #dictation-preview[hidden] { display:none; }
    .audio-status { min-height:42px; display:grid; gap:4px; align-content:start; }
    #audio-state { margin:0; font-weight:675; font-size:16px; }
    #audio-detail { margin:0; color:var(--pi-muted); font-size:13px; line-height:1.4; }
    #audio-detail:empty { display:none; }
    .activity { display:grid; gap:9px; max-height:168px; overflow:auto; border-left:2px solid var(--pi-accent); padding:12px 14px; background:color-mix(in srgb,var(--pi-custom-message-bg) 64%,transparent); }
    .activity[hidden] { display:none; }
    .activity-header { display:flex; align-items:center; justify-content:space-between; gap:16px; }
    .activity-label { color:var(--pi-accent); font:700 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace; }
    #activity-state { color:var(--pi-muted); font-size:12px; }
    #activity-text { margin:0; color:var(--pi-text); font-size:13px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }
    .composer { display:grid; gap:10px; border-top:1px solid var(--pi-border-muted); padding-top:20px; }
    .composer label { color:var(--pi-muted); font-size:12px; letter-spacing:.08em; text-transform:uppercase; }
    #draft { width:100%; min-height:112px; resize:vertical; border:1px solid var(--pi-border-muted); border-radius:12px; padding:13px 14px; color:var(--pi-text); background:var(--pi-tool-pending-bg); font:15px/1.5 system-ui,sans-serif; outline:none; caret-color:var(--pi-accent); }
    #draft:focus { border-color:var(--pi-accent); box-shadow:0 0 0 3px color-mix(in srgb,var(--pi-accent) 15%,transparent); }
    .composer-actions { min-height:44px; display:flex; align-items:center; justify-content:space-between; gap:16px; }
    #composer-status { margin:0; color:var(--pi-muted); font-size:12px; line-height:1.35; }
    #composer-status:empty { display:none; }
    #send { min-width:84px; min-height:44px; border:1px solid var(--pi-border); border-radius:10px; padding:10px 18px; color:var(--pi-accent); background:var(--pi-selected-bg); font-weight:700; cursor:pointer; }
    #send:disabled { opacity:.4; cursor:default; }
    button:focus-visible,#draft:focus-visible { outline:2px solid var(--pi-accent); outline-offset:3px; }
    @media (hover:hover) { #voice:not(:disabled):hover { transform:translateY(-2px); box-shadow:0 0 0 7px color-mix(in srgb,var(--pi-accent) 14%,transparent); } .pill-button:not(:disabled):hover,#send:not(:disabled):hover { border-color:var(--pi-accent); } }
    @media (pointer:coarse) { .modes button { min-height:44px; } }
    @media (max-width:360px) { .app-header { gap:12px; } h1 { font-size:25px; } .modes { width:160px; } }
    @media (orientation:landscape) and (max-height:520px) and (min-width:600px) { main { width:min(100%,720px); grid-template-columns:280px 1fr; align-items:start; } .app-header { grid-column:1/-1; } .voice-control { grid-column:1; grid-row:2 / span 2; } .activity,.composer { grid-column:2; } #voice { width:112px; height:112px; } }
    @keyframes spin { to { transform:rotate(360deg); } }
    @media (prefers-reduced-motion:reduce) { #voice { transition:none; } #voice[aria-busy="true"]::after { animation:none; border-color:var(--pi-accent); } }
    #voice-settings { border-top:1px solid var(--pi-border-muted); padding-top:20px; min-width:0; }
    #voice-settings summary { cursor:pointer; min-height:44px; line-height:44px; }
    #voice-settings p,#voice-settings small { color:var(--pi-muted); font-size:13px; line-height:1.5; overflow-wrap:anywhere; }
    #settings-fields { border:0; margin:0; padding:0; display:grid; gap:12px; min-width:0; }
    .provider-fields { display:grid; gap:12px; min-width:0; }
    .gemini-fields,.gemini-field { display:grid; gap:6px; min-width:0; }
    .gemini-fields { gap:12px; }
    .gemini-field a { color:var(--pi-accent); }
    .gemini-links { display:flex; flex-wrap:wrap; column-gap:12px; }
    #settings-fields [hidden] { display:none; }
    #settings-fields select, #settings-fields input[type="text"], #settings-fields input[type="number"] { width:100%; min-width:0; min-height:44px; padding:8px; color:var(--pi-text); background:var(--pi-tool-pending-bg); border:1px solid var(--pi-border-muted); border-radius:8px; font:inherit; }
    .setting-switch { display:flex; align-items:center; gap:10px; min-height:44px; font-size:14px; }
    .setting-switch input { width:18px; height:18px; flex-shrink:0; }
    #save-settings,#reload-settings { min-height:44px; padding:10px 14px; border:1px solid var(--pi-border-muted); border-radius:8px; color:var(--pi-accent); background:var(--pi-selected-bg); cursor:pointer; }
    #settings-status:empty,#settings-scope:empty { display:none; }
    #settings-fields:disabled,#reload-settings:disabled { opacity:.6; }
    #voice-settings :focus-visible { outline:2px solid var(--pi-accent); outline-offset:3px; }
    @media (orientation:landscape) and (max-height:520px) and (min-width:600px) { #voice-settings { grid-column:1/-1; } }
  </style>
</head>
<body>
  <main>
    <header class="app-header">
      <div class="brand"><h1>Gip<span class="brand-accent">Pi</span>ty</h1><p class="tagline">remote control</p></div>
      <nav class="modes" aria-label="Input mode">
        <button type="button" data-mode="conversation" aria-pressed="true">Voice</button>
        <button type="button" data-mode="dictation" aria-pressed="false">Dictate</button>
      </nav>
    </header>
    <section class="voice-control" aria-label="Audio control">
      <button id="voice" type="button" data-mode="conversation" aria-busy="false" aria-pressed="false" aria-label="Start voice">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 0 0 3.5-3.5V5a3.5 3.5 0 1 0-7 0v7a3.5 3.5 0 0 0 3.5 3.5Zm-1-10.5a1 1 0 0 1 2 0v7a1 1 0 1 1-2 0V5Zm7 6a1 1 0 0 1 1 1 7 7 0 0 1-6 6.92V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.08A7 7 0 0 1 5 12a1 1 0 1 1 2 0 5 5 0 0 0 10 0 1 1 0 0 1 1-1Z"/></svg>
      </button>
      <div class="audio-controls">
        <button id="mute" class="pill-button" type="button" aria-pressed="false" aria-label="Mute microphone" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v7a3 3 0 0 0 3 3Zm-1-10a1 1 0 1 1 2 0v7a1 1 0 1 1-2 0V5Zm7 6a1 1 0 0 1 1 1 7 7 0 0 1-6 6.93V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.07A7 7 0 0 1 5 12a1 1 0 1 1 2 0 5 5 0 0 0 10 0 1 1 0 0 1 1-1Z"/></svg><span>Mute mic</span></button>
        <button id="speaker" class="pill-button" type="button" aria-pressed="false" aria-label="Silence browser speaker" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h4l5 5V5L7 10H3Zm13.5 2A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02Z"/></svg><span>Silence speaker</span></button>
        <button id="resume" class="pill-button" type="button" hidden>Resume audio</button>
        <button id="cancel-dictation" class="pill-button" type="button" hidden>Cancel dictation</button>
      </div>
      <p id="dictation-preview" aria-live="polite" hidden></p>
      <div class="audio-status" aria-live="polite"><p id="audio-state">Tap to start voice</p><p id="audio-detail"></p></div>
    </section>
    <section id="activity" class="activity" aria-live="polite" hidden>
      <div class="activity-header"><span class="activity-label">Pi</span><span id="activity-state"></span></div>
      <p id="activity-text"></p>
    </section>
    <section class="composer">
      <label for="draft">Message</label>
      <textarea id="draft" placeholder="Type or dictate…"></textarea>
      <p id="composer-status" aria-live="polite"></p>
      <div class="composer-actions"><div id="connection" class="connection" role="status"><span class="dot"></span><span>Connecting</span></div><button id="send" type="button" disabled>Send</button></div>
    </section>
    <details id="voice-settings">
      <summary>Voice settings</summary>
      <p>Saved settings apply on the next Start. Saving does not restart or change the current call.</p>
      <p id="settings-scope"></p>
      <form id="settings-form" aria-describedby="settings-status">
        <fieldset id="settings-fields" disabled>
          <datalist id="openai-context-models"></datalist><datalist id="context-models"></datalist><datalist id="task-models"></datalist>
          <label for="setting-provider">Voice provider</label><select id="setting-provider" name="provider"></select>
          <div class="provider-fields" data-provider-section="openai">
            <label for="setting-model">Voice model</label><select id="setting-model" name="model" aria-describedby="setting-model-requirement"></select>
            <small id="setting-model-requirement"></small>
            <label data-codex-voice for="setting-voice">Primary voice</label><select data-codex-voice id="setting-voice" name="v3Voice"></select>
            <label data-codex-voice for="setting-alternate-voice">Alternate voice</label><select data-codex-voice id="setting-alternate-voice" name="v3AlternateVoice"></select>
            <label data-task-delegation for="setting-task-delegation-model">Task delegation model</label><input data-task-delegation id="setting-task-delegation-model" name="taskDelegationModel" type="text" list="task-models" autocomplete="off" spellcheck="false">
            <label data-task-delegation for="setting-task-delegation-reasoning">Task delegation reasoning</label><select data-task-delegation id="setting-task-delegation-reasoning" name="taskDelegationReasoning"></select>
            <label data-api-live-voice for="setting-api-provider" hidden>API provider</label><input data-api-live-voice id="setting-api-provider" name="apiProvider" type="text" maxlength="512" autocomplete="off" autocapitalize="none" spellcheck="false" hidden>
            <label data-api-live-voice for="setting-realtime-voice" hidden>Primary voice</label><select data-api-live-voice id="setting-realtime-voice" name="realtimeVoice" hidden></select>
            <label data-api-live-voice for="setting-realtime-alternate-voice" hidden>Alternate voice</label><select data-api-live-voice id="setting-realtime-alternate-voice" name="realtimeAlternateVoice" hidden></select>
            <label data-realtime-voice class="setting-switch" hidden><input type="checkbox" name="webSearch" aria-describedby="setting-web-search-requirement">Realtime web search</label>
            <small data-realtime-voice id="setting-web-search-requirement" hidden>Requires the Web Run extension and its account setup.</small>
            <label for="setting-context-model">Context summary model</label><input id="setting-context-model" name="contextModel" type="text" list="openai-context-models" autocomplete="off" spellcheck="false">
            <small>Off starts without a Pi context summary. Models use their own account's pricing or subscription allowance.</small>
            <label for="setting-context-reasoning">Context summary reasoning</label><select id="setting-context-reasoning" name="contextReasoning"></select>
            <label class="setting-switch"><input type="checkbox" name="autoResumeRealtime">Resume dropped calls automatically</label>
            <label class="setting-switch"><input type="checkbox" name="refreshRealtimeAfterCompaction">Refresh voice context after compaction</label>
            <label data-codex-voice class="setting-switch"><input type="checkbox" name="delegationAcknowledgements">Acknowledge delegated work</label>
            <label class="setting-switch"><input type="checkbox" name="forwardReasoningSummaries">Speak Pi reasoning summaries</label>
          </div>
          <div class="provider-fields" data-provider-section="grok" hidden>
            <label for="setting-grok-access">xAI access</label><select id="setting-grok-access" name="grokAccess"></select>
            <label for="setting-grok-model">Grok voice model</label><select id="setting-grok-model" name="grokModel"></select>
            <label for="setting-grok-voice">Primary voice</label><select id="setting-grok-voice" name="grokVoice"></select>
            <label for="setting-grok-alternate-voice">Alternate voice</label><select id="setting-grok-alternate-voice" name="grokAlternateVoice"></select>
            <label for="setting-grok-speed">Speaking speed</label><select id="setting-grok-speed" name="grokSpeed"></select>
            <label for="setting-grok-silence">Follow-up silence (seconds, 0 = off)</label><input id="setting-grok-silence" name="grokSilenceSeconds" type="number" min="0" step="0.5">
            <label for="setting-grok-language">Language</label><input id="setting-grok-language" name="grokLanguage" type="text" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false">
            <label for="setting-grok-reasoning">Reasoning</label><select id="setting-grok-reasoning" name="grokReasoning"></select>
            <label class="setting-switch"><input type="checkbox" name="grokWebSearch">Web search</label>
            <label class="setting-switch"><input type="checkbox" name="grokAutoResume">Resume dropped calls automatically</label>
            <label for="setting-grok-context-model">Context summary model</label><input id="setting-grok-context-model" name="grokContextModel" type="text" list="context-models" autocomplete="off" spellcheck="false">
            <label for="setting-grok-context-reasoning">Context summary reasoning</label><select id="setting-grok-context-reasoning" name="grokContextReasoning"></select>
          </div>
          <div class="provider-fields" data-provider-section="gemini" hidden>
            <div class="gemini-field">
              <label for="setting-gemini-voice">Preset voice ID</label>
              <input id="setting-gemini-voice" name="geminiVoice" data-gemini-key="voice" type="text" placeholder="Google default" autocomplete="off" autocapitalize="none" spellcheck="false">
              <small class="gemini-links">
                <a href="https://aistudio.google.com/live?model=gemini-4-live" target="_blank" rel="noopener noreferrer">Audition voices in Google AI Studio</a>
                <a href="https://aistudio.google.com/api-reference/voices" target="_blank" rel="noopener noreferrer">Look up preset voice IDs</a>
              </small>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-language">Language code</label>
              <input id="setting-gemini-language" data-gemini-key="languageCode" type="text" placeholder="Automatic" aria-describedby="setting-gemini-language-help" autocomplete="off" autocapitalize="none" spellcheck="false">
              <small id="setting-gemini-language-help">Paste a BCP-47 code, such as pt-BR. <a href="https://aistudio.google.com/docs/live-api/capabilities#supported-languages" target="_blank" rel="noopener noreferrer">Google's supported language codes</a></small>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-thinking">Thinking level</label>
              <select id="setting-gemini-thinking" data-gemini-key="thinkingLevel">
                <option value="">Google default</option>
                <option value="MINIMAL">Minimal</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
              </select>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-activity">Activity detection</label>
              <select id="setting-gemini-activity" data-gemini-key="activityDetection" aria-describedby="setting-gemini-manual-help">
                <option value="automatic">Automatic</option>
                <option value="manual">Manual</option>
              </select>
              <small id="setting-gemini-manual-help">In Manual mode, unmute to speak and mute the mic to submit your turn.</small>
            </div>
            <div class="gemini-fields" id="setting-gemini-automatic">
              <div class="gemini-field">
                <label for="setting-gemini-start-sensitivity">Start-of-speech sensitivity</label>
                <select id="setting-gemini-start-sensitivity" data-gemini-key="startOfSpeechSensitivity">
                  <option value="">Google default</option>
                  <option value="START_SENSITIVITY_HIGH">High</option>
                  <option value="START_SENSITIVITY_LOW">Low</option>
                </select>
              </div>
              <div class="gemini-field">
                <label for="setting-gemini-end-sensitivity">End-of-speech sensitivity</label>
                <select id="setting-gemini-end-sensitivity" data-gemini-key="endOfSpeechSensitivity">
                  <option value="">Google default</option>
                  <option value="END_SENSITIVITY_HIGH">High</option>
                  <option value="END_SENSITIVITY_LOW">Low</option>
                </select>
              </div>
              <div class="gemini-field">
                <label for="setting-gemini-prefix">Prefix padding (ms)</label>
                <input id="setting-gemini-prefix" data-gemini-key="prefixPaddingMs" type="number" min="0" step="1" placeholder="Google default" aria-describedby="setting-gemini-prefix-help">
                <small id="setting-gemini-prefix-help">How long Gemini must detect speech before confirming it has started.</small>
              </div>
              <div class="gemini-field">
                <label for="setting-gemini-silence">Silence to end turn (ms)</label>
                <input id="setting-gemini-silence" data-gemini-key="silenceDurationMs" type="number" min="0" step="1" placeholder="Google default">
              </div>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-interrupt">Interrupt Gemini when you speak</label>
              <select id="setting-gemini-interrupt" data-gemini-key="activityHandling">
                <option value="">Google default</option>
                <option value="START_OF_ACTIVITY_INTERRUPTS">Interrupt</option>
                <option value="NO_INTERRUPTION">Do not interrupt</option>
              </select>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-coverage">Turn coverage</label>
              <select id="setting-gemini-coverage" data-gemini-key="turnCoverage">
                <option value="">Google default</option>
                <option value="TURN_INCLUDES_ONLY_ACTIVITY">Activity only</option>
                <option value="TURN_INCLUDES_ALL_INPUT">All input</option>
                <option value="TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO">Audio activity and all video</option>
              </select>
            </div>
            <div class="gemini-field">
              <label for="setting-gemini-context">Context summary model</label>
              <input id="setting-gemini-context" name="geminiContextModel" data-gemini-key="contextModel" type="text" list="context-models" autocomplete="off" spellcheck="false">
            </div>
          </div>
          <button id="save-settings" type="submit">Save settings</button>
        </fieldset>
        <p id="settings-status" role="status"></p>
        <button id="reload-settings" type="button">Reload settings</button>
      </form>
      <p>This browser uses its own microphone and speaker. Choose browser devices in your browser or system settings; native host device choices stay in Pi settings.</p>
      <p>API keys stay in Pi. Closing this page leaves the host call running; Stop ends it.</p>
    </details>
  </main>
  <script src="${LAN_REMOTE_CLIENT_PATH}"></script>
  <script>${LAN_VOICE_BROWSER_SCRIPT}</script>
  <script>${LAN_VOICE_BROWSER_SETTINGS_SCRIPT}</script>
</body>
</html>`;
}
