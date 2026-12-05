import type { Theme } from "@earendil-works/pi-coding-agent";
import { LAN_VOICE_APP_NAME } from "./app-assets.ts";
import { LAN_VOICE_BROWSER_SCRIPT } from "./browser-script.ts";
import { LAN_VOICE_BROWSER_SETTINGS_SCRIPT } from "./browser-settings-script.ts";
import { LAN_REMOTE_CLIENT_PATH } from "./discovery.ts";
import { resolveLanVoiceWebTheme } from "./theme.ts";
import {
	GEMINI_PRESET_VOICES,
	LAN_VOICE_PROVIDER_ICONS,
} from "./web-ui-icons.ts";
import { LAN_VOICE_WEB_UI_STYLES } from "./web-ui-styles.ts";

const KEY_ICON =
	'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>';

const GEMINI_VOICE_DATALIST_OPTIONS = GEMINI_PRESET_VOICES.map(
	(voice) => `<option value="${voice}"></option>`,
).join("");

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
  <meta name="apple-mobile-web-app-title" content="${LAN_VOICE_APP_NAME}">
  <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
  <link rel="manifest" href="/manifest.webmanifest">
  <title>${LAN_VOICE_APP_NAME}</title>
  <style>
    :root { ${theme.variables}; color-scheme:${theme.colorScheme}; }
    ${LAN_VOICE_WEB_UI_STYLES}
  </style>
</head>
<body>
  <div id="app-shell" class="app-shell" data-settings-open="false">
    <header class="app-header">
      <div class="brand-group">
        <button id="settings-back" class="icon-btn" type="button" title="Back to voice" aria-label="Back to voice">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <div id="connection" class="connection" role="status" title="Connecting"><span class="dot"></span><span class="sr-only">Connecting</span></div>
        <h1 class="brand-title">${LAN_VOICE_APP_NAME}</h1>
      </div>
      <div class="header-actions">
        <button id="provider-chip" class="provider-chip" type="button" title="Switch voice provider" hidden>
          <span id="chip-icon" style="display:inline-flex;"></span>
          <span id="chip-label"></span>
        </button>
        <button id="settings-toggle" class="icon-btn" type="button" aria-pressed="false" aria-expanded="false" title="Voice settings" aria-label="Voice settings">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>
      </div>
    </header>

    <main class="app-body">
      <section class="voice-control" data-voice-state="idle" aria-label="Audio control">
        <div class="voice-top">
          <div class="modes" role="group" aria-label="Input mode">
            <button type="button" data-mode="conversation" aria-pressed="true" title="Live voice conversation">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="10" x2="4" y2="14"/><line x1="8" y1="6" x2="8" y2="18"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="16" y1="7" x2="16" y2="17"/><line x1="20" y1="10" x2="20" y2="14"/></svg>
              <span>Voice</span>
            </button>
            <button type="button" data-mode="dictation" aria-pressed="false" title="Dictate into message box">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              <span>Dictate</span>
            </button>
          </div>
        </div>

        <div class="voice-center">
          <div class="mic-shell">
            <button id="voice" type="button" data-mode="conversation" aria-busy="false" aria-pressed="false" aria-label="Start voice" title="Start voice">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 0 0 3.5-3.5V5a3.5 3.5 0 1 0-7 0v7a3.5 3.5 0 0 0 3.5 3.5Zm-1-10.5a1 1 0 0 1 2 0v7a1 1 0 1 1-2 0V5Zm7 6a1 1 0 0 1 1 1 7 7 0 0 1-6 6.92V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.08A7 7 0 0 1 5 12a1 1 0 1 1 2 0 5 5 0 0 0 10 0 1 1 0 0 1 1-1Z"/></svg>
            </button>
            <span class="mic-ring" aria-hidden="true"></span>
          </div>
        </div>

        <div class="voice-bottom">
          <div class="audio-status" aria-live="polite"><p id="audio-state">Ready</p><p id="audio-detail"></p></div>
          <div class="audio-controls">
            <button id="mute" class="icon-btn warn" type="button" aria-pressed="false" aria-label="Mute microphone" title="Mute microphone" hidden>
              <svg class="icon-default" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
              <svg class="icon-alt" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
            </button>
            <button id="speaker" class="icon-btn warn" type="button" aria-pressed="false" aria-label="Silence browser speaker" title="Silence browser speaker" hidden>
              <svg class="icon-default" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              <svg class="icon-alt" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>
            </button>
            <button id="resume" class="icon-btn accent" type="button" aria-label="Resume browser audio" title="Resume browser audio" hidden>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            </button>
            <button id="cancel-dictation" class="icon-btn warn" type="button" aria-label="Cancel dictation" title="Cancel dictation" hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <p id="dictation-preview" aria-live="polite" hidden></p>
        </div>
      </section>

      <div class="side-pane">
        <div class="console-pane">
          <section id="activity" class="activity" aria-live="polite" hidden>
            <div class="activity-header"><span class="activity-label">Pi</span><span id="activity-state"></span></div>
            <p id="activity-text"></p>
          </section>

          <section class="composer" aria-label="Message composer">
            <p id="composer-status" aria-live="polite"></p>
            <form id="composer-form" class="composer-shell">
              <label for="draft" class="sr-only">Message Pi</label>
              <textarea id="draft" rows="1" placeholder="Message Pi…"></textarea>
              <button id="send" type="submit" disabled aria-label="Send message" title="Send message">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
              </button>
            </form>
          </section>
        </div>

        <section id="voice-settings" class="settings-pane" aria-label="Voice settings">
          <div class="settings-head">
            <div class="settings-tabs" role="tablist" aria-label="Settings section">
              <button type="button" class="tab-btn" role="tab" id="tab-provider" aria-selected="true" tabindex="0">Provider</button>
              <button type="button" class="tab-btn" role="tab" id="tab-context" aria-selected="false" tabindex="-1">Context</button>
            </div>
            <button id="settings-close" class="icon-btn" type="button" title="Close settings" aria-label="Close settings">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          <form id="settings-form" aria-describedby="settings-status">
            <div class="settings-scroll">
              <fieldset id="settings-fields" disabled>
                <div id="panel-provider" role="tabpanel" aria-labelledby="tab-provider">
                  <div class="form-grid">
                    <fieldset class="provider-fieldset">
                      <legend class="sr-only">Voice provider</legend>
                      <div class="provider-grid">
                        <label class="provider-option" data-provider-choice="openai" title="OpenAI">
                          <input type="radio" name="provider" value="openai">
                          ${LAN_VOICE_PROVIDER_ICONS.openai}
                          <span>OpenAI</span>
                        </label>
                        <label class="provider-option" data-provider-choice="grok" title="Grok (xAI)">
                          <input type="radio" name="provider" value="grok">
                          ${LAN_VOICE_PROVIDER_ICONS.grok}
                          <span>Grok</span>
                        </label>
                        <label class="provider-option" data-provider-choice="gemini" title="Gemini">
                          <input type="radio" name="provider" value="gemini">
                          ${LAN_VOICE_PROVIDER_ICONS.gemini}
                          <span>Gemini</span>
                        </label>
                      </div>
                    </fieldset>

                    <div class="provider-fields" data-provider-section="openai">
                      <div class="field">
                        <label for="setting-model">Voice model</label>
                        <select id="setting-model" name="model" aria-describedby="setting-model-requirement"></select>
                      </div>
                      <div id="openai-auth-note" class="auth-note ok">
                        ${KEY_ICON}
                        <span id="setting-model-requirement"></span>
                      </div>
                      <div class="field-row" data-codex-voice>
                        <div class="field">
                          <label for="setting-voice">Primary voice</label>
                          <select id="setting-voice" name="v3Voice"></select>
                        </div>
                        <div class="field">
                          <label for="setting-alternate-voice">Alternate voice</label>
                          <select id="setting-alternate-voice" name="v3AlternateVoice"></select>
                        </div>
                      </div>
                      <div class="field" data-api-live-voice hidden>
                        <label for="setting-api-provider">API provider</label>
                        <input id="setting-api-provider" name="apiProvider" type="text" maxlength="512" autocomplete="off" autocapitalize="none" spellcheck="false">
                      </div>
                      <div class="field-row" data-api-live-voice hidden>
                        <div class="field">
                          <label for="setting-realtime-voice">Primary voice</label>
                          <select id="setting-realtime-voice" name="realtimeVoice"></select>
                        </div>
                        <div class="field">
                          <label for="setting-realtime-alternate-voice">Alternate voice</label>
                          <select id="setting-realtime-alternate-voice" name="realtimeAlternateVoice"></select>
                        </div>
                      </div>
                      <div class="field-row" data-task-delegation>
                        <div class="field">
                          <label for="setting-task-delegation-model">Task delegation model</label>
                          <select id="setting-task-delegation-model" name="taskDelegationModel"></select>
                        </div>
                        <div class="field">
                          <label for="setting-task-delegation-reasoning">Delegation reasoning</label>
                          <select id="setting-task-delegation-reasoning" name="taskDelegationReasoning"></select>
                        </div>
                      </div>
                      <div class="switch-list">
                        <label class="switch-row" data-realtime-voice hidden>
                          <span>Realtime web search</span>
                          <input class="pi-switch" type="checkbox" role="switch" switch name="webSearch" aria-describedby="setting-web-search-requirement">
                        </label>
                        <label class="switch-row">
                          <span>Resume dropped calls</span>
                          <input class="pi-switch" type="checkbox" role="switch" switch name="autoResumeRealtime">
                        </label>
                        <label class="switch-row" data-codex-voice>
                          <span>Acknowledge delegated work</span>
                          <input class="pi-switch" type="checkbox" role="switch" switch name="delegationAcknowledgements">
                        </label>
                      </div>
                      <p class="field-note" data-realtime-voice id="setting-web-search-requirement" hidden></p>
                    </div>

                    <div class="provider-fields" data-provider-section="grok" hidden>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-grok-access">xAI access</label>
                          <select id="setting-grok-access" name="grokAccess"></select>
                        </div>
                        <div class="field">
                          <label for="setting-grok-model">Voice model</label>
                          <select id="setting-grok-model" name="grokModel"></select>
                        </div>
                      </div>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-grok-voice">Primary voice</label>
                          <select id="setting-grok-voice" name="grokVoice"></select>
                        </div>
                        <div class="field">
                          <label for="setting-grok-alternate-voice">Alternate voice</label>
                          <select id="setting-grok-alternate-voice" name="grokAlternateVoice"></select>
                        </div>
                      </div>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-grok-speed">Speaking speed</label>
                          <select id="setting-grok-speed" name="grokSpeed"></select>
                        </div>
                        <div class="field">
                          <label for="setting-grok-silence">Follow-up silence (s)</label>
                          <input id="setting-grok-silence" name="grokSilenceSeconds" type="number" min="0" step="any" placeholder="0 = off">
                        </div>
                      </div>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-grok-language">Language</label>
                          <input id="setting-grok-language" name="grokLanguage" type="text" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="auto">
                        </div>
                        <div class="field">
                          <label for="setting-grok-reasoning">Reasoning</label>
                          <select id="setting-grok-reasoning" name="grokReasoning"></select>
                        </div>
                      </div>
                      <div class="switch-list">
                        <label class="switch-row">
                          <span>Web search</span>
                          <input class="pi-switch" type="checkbox" role="switch" switch name="grokWebSearch">
                        </label>
                        <label class="switch-row">
                          <span>Resume dropped calls</span>
                          <input class="pi-switch" type="checkbox" role="switch" switch name="grokAutoResume">
                        </label>
                      </div>
                    </div>

                    <div class="provider-fields" data-provider-section="gemini" hidden>
                      <div class="auth-note">
                        ${KEY_ICON}
                        <span>Requires a Google AI Studio / Gemini API key in Pi (not covered by subscriptions).</span>
                      </div>
                      <div class="field">
                        <label for="setting-gemini-voice">Preset voice ID</label>
                        <div class="input-with-actions">
                          <input id="setting-gemini-voice" list="gemini-voice-list" name="geminiVoice" data-gemini-key="voice" type="text" placeholder="Default (Zephyr)" autocomplete="off" autocapitalize="none" spellcheck="false">
                          <a class="icon-btn" href="https://aistudio.google.com/live?model=gemini-4-live" target="_blank" rel="noopener noreferrer" title="Audition voices in Google AI Studio" aria-label="Audition voices in Google AI Studio">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></svg>
                          </a>
                          <a class="icon-btn" href="https://aistudio.google.com/api-reference/voices" target="_blank" rel="noopener noreferrer" title="Preset voice ID reference" aria-label="Preset voice ID reference">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
                          </a>
                        </div>
                        <datalist id="gemini-voice-list">${GEMINI_VOICE_DATALIST_OPTIONS}</datalist>
                      </div>
                      <div class="field">
                        <label for="setting-gemini-language">Language code</label>
                        <div class="input-with-actions">
                          <input id="setting-gemini-language" data-gemini-key="languageCode" type="text" placeholder="Default (en-US)" autocomplete="off" autocapitalize="none" spellcheck="false">
                          <a class="icon-btn" href="https://aistudio.google.com/docs/live-api/capabilities#supported-languages" target="_blank" rel="noopener noreferrer" title="Supported language codes" aria-label="Supported language codes">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                          </a>
                        </div>
                      </div>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-gemini-thinking">Thinking level</label>
                          <select id="setting-gemini-thinking" data-gemini-key="thinkingLevel">
                            <option value="">Default (Minimal)</option>
                            <option value="MINIMAL">Minimal</option>
                            <option value="LOW">Low</option>
                            <option value="MEDIUM">Medium</option>
                            <option value="HIGH">High</option>
                          </select>
                        </div>
                        <div class="field">
                          <label for="setting-gemini-activity">Activity detection</label>
                          <select id="setting-gemini-activity" data-gemini-key="activityDetection">
                            <option value="automatic">Automatic</option>
                            <option value="manual">Manual (mute submits)</option>
                          </select>
                        </div>
                      </div>
                      <div class="sub-box" id="setting-gemini-automatic">
                        <div class="field-row">
                          <div class="field">
                            <label for="setting-gemini-start-sensitivity">Start sensitivity</label>
                            <select id="setting-gemini-start-sensitivity" data-gemini-key="startOfSpeechSensitivity">
                              <option value="">Default (High)</option>
                              <option value="START_SENSITIVITY_HIGH">High</option>
                              <option value="START_SENSITIVITY_LOW">Low</option>
                            </select>
                          </div>
                          <div class="field">
                            <label for="setting-gemini-end-sensitivity">End sensitivity</label>
                            <select id="setting-gemini-end-sensitivity" data-gemini-key="endOfSpeechSensitivity">
                              <option value="">Default (High)</option>
                              <option value="END_SENSITIVITY_HIGH">High</option>
                              <option value="END_SENSITIVITY_LOW">Low</option>
                            </select>
                          </div>
                        </div>
                        <div class="field-row">
                          <div class="field">
                            <label for="setting-gemini-prefix">Prefix padding (ms)</label>
                            <input id="setting-gemini-prefix" data-gemini-key="prefixPaddingMs" type="number" min="0" step="1" placeholder="Server default">
                          </div>
                          <div class="field">
                            <label for="setting-gemini-silence">Silence end (ms)</label>
                            <input id="setting-gemini-silence" data-gemini-key="silenceDurationMs" type="number" min="0" step="1" placeholder="Default (~800)">
                          </div>
                        </div>
                      </div>
                      <div class="field-row">
                        <div class="field">
                          <label for="setting-gemini-interrupt">Interrupt on speech</label>
                          <select id="setting-gemini-interrupt" data-gemini-key="activityHandling">
                            <option value="">Default (Interrupt)</option>
                            <option value="START_OF_ACTIVITY_INTERRUPTS">Interrupt</option>
                            <option value="NO_INTERRUPTION">Do not interrupt</option>
                          </select>
                        </div>
                        <div class="field">
                          <label for="setting-gemini-coverage">Turn coverage</label>
                          <select id="setting-gemini-coverage" data-gemini-key="turnCoverage">
                            <option value="">Default (Audio + video)</option>
                            <option value="TURN_INCLUDES_ONLY_ACTIVITY">Activity only</option>
                            <option value="TURN_INCLUDES_ALL_INPUT">All input</option>
                            <option value="TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO">Audio + all video</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div id="panel-context" role="tabpanel" aria-labelledby="tab-context" hidden>
                  <div class="form-grid">
                    <div class="field">
                      <label for="setting-context-model">Context summary model</label>
                      <select id="setting-context-model" name="contextModel"></select>
                    </div>
                    <div class="field">
                      <label for="setting-context-reasoning">Context summary reasoning</label>
                      <select id="setting-context-reasoning" name="contextReasoning"></select>
                    </div>
                    <div class="switch-list">
                      <label class="switch-row">
                        <span>Speak Pi reasoning summaries</span>
                        <input class="pi-switch" type="checkbox" role="switch" switch name="forwardReasoningSummaries">
                      </label>
                      <label class="switch-row">
                        <span>Refresh voice after compaction</span>
                        <input class="pi-switch" type="checkbox" role="switch" switch name="refreshAfterCompaction">
                      </label>
                    </div>
                  </div>
                </div>
              </fieldset>
            </div>

            <div class="settings-foot">
              <div class="foot-meta">
                <p id="settings-status" role="status">Applies on next start</p>
              </div>
              <div class="foot-actions">
                <button id="reload-settings" class="icon-btn" type="button" title="Reload settings from Pi" aria-label="Reload settings from Pi">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                </button>
                <button id="save-settings" type="submit" disabled title="Save settings">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                  <span>Save</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>
    </main>
  </div>
  <script src="${LAN_REMOTE_CLIENT_PATH}"></script>
  <script>${LAN_VOICE_BROWSER_SCRIPT}</script>
  <script>${LAN_VOICE_BROWSER_SETTINGS_SCRIPT}</script>
</body>
</html>`;
}
