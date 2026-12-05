export const LAN_VOICE_WEB_UI_STYLES = String.raw`
* { box-sizing:border-box; }
::selection { background:var(--pi-selected-bg); color:var(--pi-text); }
.sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; border:0; }
[hidden] { display:none !important; }

html, body {
  margin:0;
  height:100svh;
  height:100dvh;
  overflow:hidden;
  background:var(--pi-user-message-bg);
  color:var(--pi-text);
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  font-size:13px;
  line-height:1.45;
  accent-color:var(--pi-accent);
  scrollbar-color:var(--pi-border) transparent;
  -webkit-font-smoothing:antialiased;
}

.app-shell {
  width:min(100%, 960px);
  height:100%;
  margin:0 auto;
  display:flex;
  flex-direction:column;
  padding-top:env(safe-area-inset-top);
  padding-right:env(safe-area-inset-right);
  padding-bottom:env(safe-area-inset-bottom);
  padding-left:env(safe-area-inset-left);
}

/* Top bar */
.app-header {
  flex-shrink:0;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  min-height:52px;
  padding:10px 14px;
  border-bottom:1px solid var(--pi-border-muted);
  background:var(--pi-user-message-bg);
}

.brand-group { display:flex; align-items:center; gap:9px; min-width:0; }
.brand-title {
  margin:0;
  font:650 15px/1 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  letter-spacing:-.025em;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}

.connection { display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; flex-shrink:0; }
.dot { width:8px; height:8px; border-radius:50%; background:var(--pi-dim); transition:background-color 150ms ease,box-shadow 150ms ease; }
.connection.online .dot { background:var(--pi-success); box-shadow:0 0 8px color-mix(in srgb,var(--pi-success) 55%,transparent); }

.header-actions { display:flex; align-items:center; gap:6px; flex-shrink:0; }

.provider-chip {
  display:inline-flex;
  align-items:center;
  gap:6px;
  height:34px;
  max-width:190px;
  padding:0 11px;
  border-radius:999px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  color:var(--pi-text);
  font:550 12px/1 inherit;
  cursor:pointer;
  transition:border-color 140ms ease,background-color 140ms ease;
}
.provider-chip svg { width:14px; height:14px; color:var(--pi-accent); flex-shrink:0; }
.provider-chip span:last-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.icon-btn {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:34px;
  height:34px;
  border-radius:10px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  color:var(--pi-muted);
  text-decoration:none;
  cursor:pointer;
  flex-shrink:0;
  transition:border-color 140ms ease,color 140ms ease,background-color 140ms ease,transform 100ms ease;
}
.icon-btn svg { width:16px; height:16px; }
.icon-btn:active:not(:disabled) { transform:scale(.96); }
.icon-btn[aria-pressed="true"] { color:var(--pi-accent); border-color:var(--pi-accent); background:var(--pi-selected-bg); }
.icon-btn.warn[aria-pressed="true"] { color:var(--pi-warning); border-color:var(--pi-warning); background:color-mix(in srgb,var(--pi-warning) 12%,var(--pi-tool-pending-bg)); }
.icon-btn.accent { color:var(--pi-accent); border-color:var(--pi-accent); background:var(--pi-selected-bg); }
.icon-btn:disabled { opacity:.4; cursor:default; }

.icon-btn .icon-alt { display:none; }
.icon-btn[aria-pressed="true"] .icon-default { display:none; }
.icon-btn[aria-pressed="true"] .icon-alt { display:block; }

/* Main body: locked height, no page-level shift */
.app-body {
  flex:1;
  min-height:0;
  display:grid;
  grid-template-columns:1fr;
  grid-template-rows:1fr auto;
  overflow:hidden;
}

.app-shell[data-settings-open="true"] .app-body { grid-template-rows:1fr; }
.app-shell[data-settings-open="true"] .voice-control { display:none; }
.app-shell[data-settings-open="true"] .console-pane { display:none; }
.app-shell[data-settings-open="false"] .settings-pane { display:none; }
.app-shell[data-settings-open="false"] #settings-back { display:none; }
#settings-close { display:none; }

/* Voice stage: strict 1fr / auto / 1fr grid locks hero mic dead-center */
.voice-control {
  min-height:0;
  display:grid;
  grid-template-rows:1fr auto 1fr;
  justify-items:center;
  padding:16px 20px;
  text-align:center;
  overflow-y:auto;
}

.voice-top { align-self:end; min-height:0; padding-bottom:22px; }
.voice-center { align-self:center; }
.voice-bottom {
  align-self:start;
  width:min(100%, 340px);
  padding-top:20px;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:12px;
  min-height:0;
}

.modes {
  display:inline-grid;
  grid-template-columns:1fr 1fr;
  gap:3px;
  padding:3px;
  border-radius:12px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
}

.modes button {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:6px;
  min-width:92px;
  min-height:34px;
  padding:0 12px;
  border:0;
  border-radius:9px;
  background:transparent;
  color:var(--pi-muted);
  font:600 12px/1 inherit;
  cursor:pointer;
  transition:background-color 140ms ease,color 140ms ease;
}
.modes button svg { width:14px; height:14px; }
.modes button[aria-pressed="true"] { color:var(--pi-accent); background:var(--pi-selected-bg); }
.modes button:disabled { cursor:default; opacity:.6; }

.mic-shell { position:relative; display:grid; place-items:center; padding:12px; }
.mic-ring {
  position:absolute;
  inset:0;
  border-radius:50%;
  border:1px solid var(--pi-border-muted);
  pointer-events:none;
  transition:border-color 160ms ease,transform 200ms ease,opacity 160ms ease;
}

#voice {
  position:relative;
  width:136px;
  height:136px;
  border:1.5px solid var(--pi-border);
  border-radius:50%;
  display:grid;
  place-items:center;
  cursor:pointer;
  color:var(--pi-accent);
  background:var(--pi-selected-bg);
  box-shadow:0 0 0 6px color-mix(in srgb,var(--pi-border) 9%,transparent);
  transition:transform 140ms ease,background-color 150ms ease,border-color 150ms ease,color 150ms ease,box-shadow 150ms ease;
}
#voice::after { content:""; position:absolute; inset:-8px; border:2px solid transparent; border-radius:inherit; pointer-events:none; }
#voice:active { transform:scale(.97); }
#voice[aria-pressed="true"][data-mode="conversation"] {
  color:var(--pi-success);
  background:var(--pi-tool-success-bg);
  border-color:var(--pi-success);
  box-shadow:0 0 0 8px color-mix(in srgb,var(--pi-success) 14%,transparent);
}
#voice[aria-pressed="true"][data-mode="conversation"] + .mic-ring {
  border-color:color-mix(in srgb,var(--pi-success) 38%,transparent);
  animation:breathe 2.2s ease-in-out infinite;
}
#voice[aria-pressed="true"][data-mode="dictation"] {
  color:var(--pi-warning);
  border-color:var(--pi-warning);
  background:color-mix(in srgb,var(--pi-warning) 12%,var(--pi-tool-pending-bg));
  box-shadow:0 0 0 8px color-mix(in srgb,var(--pi-warning) 14%,transparent);
}
#voice[aria-pressed="true"][data-mode="dictation"] + .mic-ring {
  border-color:color-mix(in srgb,var(--pi-warning) 42%,transparent);
  animation:breathe 1.6s ease-in-out infinite;
}
#voice[aria-busy="true"]::after { border-top-color:var(--pi-accent); animation:spin 800ms linear infinite; }
#voice:disabled { cursor:wait; opacity:.65; transform:none; }
#voice svg { width:44px; height:44px; fill:currentColor; }

.audio-status { display:grid; gap:3px; min-height:20px; }
#audio-state { margin:0; font-weight:625; font-size:14px; color:var(--pi-muted); }
.voice-control[data-voice-state="live"] #audio-state { color:var(--pi-success); }
.voice-control[data-voice-state="dictate"] #audio-state { color:var(--pi-warning); }
.voice-control[data-voice-state="error"] #audio-state { color:var(--pi-error); }
#audio-detail { margin:0; color:var(--pi-muted); font-size:12px; line-height:1.4; }
#audio-detail:empty { display:none; }

.audio-controls { display:flex; flex-wrap:wrap; justify-content:center; gap:10px; }
.audio-controls:not(:has(> :not([hidden]))) { display:none; }
.audio-controls .icon-btn { width:40px; height:40px; border-radius:50%; }

#dictation-preview {
  margin:0;
  width:100%;
  max-height:76px;
  overflow-y:auto;
  padding:8px 11px;
  border-radius:10px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  color:var(--pi-text);
  font-size:12px;
  line-height:1.45;
  text-align:left;
  white-space:pre-wrap;
  overflow-wrap:anywhere;
}

/* Side pane: Console (Activity + Composer) and Settings */
.side-pane { display:flex; flex-direction:column; min-height:0; overflow:hidden; }

.console-pane {
  flex:1;
  min-height:0;
  display:flex;
  flex-direction:column;
  justify-content:flex-end;
  gap:12px;
  padding:0 14px 14px;
}

.activity {
  display:grid;
  gap:6px;
  max-height:168px;
  overflow-y:auto;
  border-left:2px solid var(--pi-accent);
  border-radius:0 10px 10px 0;
  padding:10px 13px;
  background:color-mix(in srgb,var(--pi-custom-message-bg) 78%,transparent);
}
.activity-header { display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:12px; }
.activity-label { color:var(--pi-accent); font:700 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace; }
#activity-state { color:var(--pi-muted); font-size:12px; }
#activity-text { margin:0; color:var(--pi-text); font-size:13px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }

.composer { display:grid; gap:6px; }
#composer-status { margin:0; padding-left:4px; color:var(--pi-muted); font-size:12px; line-height:1.35; }
#composer-status:empty { display:none; }

.composer-shell {
  display:flex;
  align-items:flex-end;
  gap:8px;
  padding:8px 8px 8px 13px;
  border-radius:14px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  transition:border-color 140ms ease,box-shadow 140ms ease;
}
.composer-shell:focus-within {
  border-color:var(--pi-accent);
  box-shadow:0 0 0 3px color-mix(in srgb,var(--pi-accent) 14%,transparent);
}

#draft {
  flex:1;
  width:100%;
  height:auto;
  field-sizing:content;
  min-height:40px;
  max-height:136px;
  padding:8px 0;
  border:0;
  background:transparent;
  color:var(--pi-text);
  font:14px/1.45 inherit;
  resize:none;
  outline:none;
  caret-color:var(--pi-accent);
}
@supports not (field-sizing: content) {
  #draft { min-height:54px; resize:vertical; }
}
#draft::placeholder { color:var(--pi-dim); }

#send {
  width:38px;
  height:38px;
  border:1px solid var(--pi-border);
  border-radius:10px;
  background:var(--pi-selected-bg);
  color:var(--pi-accent);
  display:inline-flex;
  align-items:center;
  justify-content:center;
  cursor:pointer;
  flex-shrink:0;
  transition:border-color 140ms ease,opacity 140ms ease;
}
#send svg { width:16px; height:16px; }
#send:disabled { opacity:.38; cursor:default; }
#send[aria-busy="true"] svg { animation:spin 800ms linear infinite; }

/* Settings pane: internal scrolling only */
.settings-pane {
  flex:1;
  min-height:0;
  display:flex;
  flex-direction:column;
  background:var(--pi-user-message-bg);
}

.settings-head {
  flex-shrink:0;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:0 14px;
  min-height:46px;
  border-bottom:1px solid var(--pi-border-muted);
}

.settings-tabs { display:flex; align-items:stretch; gap:4px; height:46px; }
.tab-btn {
  position:relative;
  display:inline-flex;
  align-items:center;
  padding:0 12px;
  border:0;
  background:transparent;
  color:var(--pi-muted);
  font:600 13px/1 inherit;
  cursor:pointer;
  transition:color 140ms ease;
}
.tab-btn[aria-selected="true"] { color:var(--pi-accent); }
.tab-btn[aria-selected="true"]::after {
  content:"";
  position:absolute;
  inset:auto 4px 0;
  border-block-end:2px solid var(--pi-accent);
}

#settings-form { flex:1; min-height:0; display:flex; flex-direction:column; }

.settings-scroll {
  flex:1;
  min-height:0;
  overflow-y:auto;
  padding:14px 16px 18px;
}

#settings-fields { border:0; margin:0; padding:0; display:grid; gap:14px; min-width:0; }
#settings-fields:disabled, #reload-settings:disabled { opacity:.6; }

.provider-fieldset { border:0; margin:0; padding:0; min-width:0; }
.provider-grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; }

.provider-option {
  position:relative;
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  gap:7px;
  padding:11px 8px;
  border-radius:12px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  color:var(--pi-muted);
  font:600 12px/1 inherit;
  cursor:pointer;
  transition:border-color 140ms ease,background-color 140ms ease,color 140ms ease;
}
.provider-option input[type="radio"] { position:absolute; inset:0; opacity:0; margin:0; cursor:pointer; }
.provider-option svg { width:20px; height:20px; }
.provider-option:has(:checked) { border-color:var(--pi-accent); background:var(--pi-selected-bg); color:var(--pi-accent); }
.provider-option:has(:focus-visible) { outline:2px solid var(--pi-accent); outline-offset:2px; }

.auth-note {
  display:flex;
  align-items:center;
  gap:8px;
  padding:8px 10px;
  border-radius:9px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-custom-message-bg);
  color:var(--pi-muted);
  font-size:12px;
  line-height:1.4;
}
.auth-note svg { width:14px; height:14px; color:var(--pi-warning); flex-shrink:0; }
.auth-note.ok svg { color:var(--pi-accent); }
.field-note { margin:0; color:var(--pi-muted); font-size:12px; line-height:1.4; }
.field-note:empty { display:none; }

.form-grid, .provider-fields { display:grid; gap:12px; min-width:0; }
.field-row { display:grid; grid-template-columns:1fr 1fr; gap:10px; min-width:0; }
.field { display:grid; gap:5px; min-width:0; }
.field label { font-size:12px; font-weight:550; color:var(--pi-muted); }
.input-with-actions { display:flex; align-items:center; gap:6px; min-width:0; }
.input-with-actions .icon-btn { width:38px; height:38px; border-radius:9px; color:var(--pi-accent); }

#settings-fields select,
#settings-fields input[type="text"],
#settings-fields input[type="number"] {
  width:100%;
  min-width:0;
  height:38px;
  padding:0 10px;
  border-radius:9px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  color:var(--pi-text);
  font:inherit;
  font-size:13px;
  outline:none;
}
#settings-fields select:focus,
#settings-fields input:focus { border-color:var(--pi-accent); }
#settings-fields select:disabled,
#settings-fields input:disabled { opacity:.45; cursor:not-allowed; }

@media (pointer: fine) {
  @supports (appearance: base-select) {
    #settings-fields select,
    #settings-fields select::picker(select) { appearance:base-select; }
    #settings-fields select { align-items:center; }
    #settings-fields select::picker(select) {
      background:var(--pi-tool-pending-bg);
      color:var(--pi-text);
      border:1px solid var(--pi-border);
      border-radius:10px;
      padding:4px;
    }
    #settings-fields select option { padding:6px 8px; border-radius:6px; color:var(--pi-text); }
    #settings-fields select option:hover,
    #settings-fields select option:checked { background:var(--pi-selected-bg); color:var(--pi-accent); }
  }
}

.sub-box {
  display:grid;
  gap:10px;
  padding:12px;
  border-radius:12px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-custom-message-bg);
}

.switch-list {
  display:grid;
  border-radius:12px;
  border:1px solid var(--pi-border-muted);
  background:var(--pi-tool-pending-bg);
  overflow:hidden;
}
.switch-row {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  min-height:42px;
  padding:9px 12px;
  font-size:13px;
  color:var(--pi-text);
  cursor:pointer;
}
.switch-row:not([hidden]) ~ .switch-row:not([hidden]) { border-top:1px solid var(--pi-border-muted); }
.switch-row:has(input:disabled) { opacity:.45; cursor:not-allowed; }

input.pi-switch {
  appearance:none;
  -webkit-appearance:none;
  position:relative;
  width:34px;
  height:20px;
  margin:0;
  flex-shrink:0;
  border-radius:999px;
  border:1px solid var(--pi-border);
  background:var(--pi-user-message-bg);
  cursor:inherit;
  transition:background-color 140ms ease,border-color 140ms ease;
}
input.pi-switch::after {
  content:"";
  position:absolute;
  top:2px;
  left:2px;
  width:14px;
  height:14px;
  border-radius:50%;
  background:var(--pi-muted);
  transition:transform 140ms ease,background-color 140ms ease;
}
input.pi-switch:checked { background:var(--pi-selected-bg); border-color:var(--pi-accent); }
input.pi-switch:checked::after { transform:translateX(14px); background:var(--pi-accent); }

.settings-foot {
  flex-shrink:0;
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:8px 10px;
  padding:11px 16px;
  border-top:1px solid var(--pi-border-muted);
  background:var(--pi-user-message-bg);
}
.foot-meta { flex:1 1 160px; min-width:0; display:grid; gap:1px; }
#settings-status {
  margin:0;
  font-size:12px;
  color:var(--pi-muted);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}
#settings-status[data-tone="saved"] { color:var(--pi-success); }
#settings-status[data-tone="error"] {
  color:var(--pi-error);
  white-space:normal;
  overflow:visible;
  text-overflow:clip;
  line-height:1.4;
}
.foot-actions { display:flex; align-items:center; gap:8px; flex-shrink:0; }

#save-settings {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:6px;
  height:36px;
  padding:0 13px;
  border-radius:10px;
  border:1px solid var(--pi-accent);
  background:var(--pi-selected-bg);
  color:var(--pi-accent);
  font:650 12px/1 inherit;
  cursor:pointer;
}
#save-settings svg { width:14px; height:14px; }
#save-settings:disabled { opacity:.45; cursor:default; }

button:focus-visible, select:focus-visible, input:focus-visible, a:focus-visible {
  outline:2px solid var(--pi-accent);
  outline-offset:2px;
}

@media (hover: hover) {
  #voice:not(:disabled):hover { border-color:var(--pi-accent); box-shadow:0 0 0 8px color-mix(in srgb,var(--pi-accent) 13%,transparent); }
  .provider-chip:hover, .icon-btn:not(:disabled):hover, #send:not(:disabled):hover { border-color:var(--pi-accent); color:var(--pi-text); }
  .tab-btn:hover { color:var(--pi-text); }
  .provider-option:hover { border-color:var(--pi-border); color:var(--pi-text); }
}

@media (pointer: coarse) {
  .modes button { min-height:40px; }
  .icon-btn { width:38px; height:38px; }
  #settings-fields select, #settings-fields input[type="text"], #settings-fields input[type="number"] { height:42px; }
  .input-with-actions .icon-btn { width:42px; height:42px; }
}

@media (max-width: 390px) {
  .field-row { grid-template-columns:1fr; }
  .provider-chip { max-width:142px; }
}

@media (max-height: 700px) {
  .activity { max-height:124px; }
}

/* Wide / desktop & landscape split: keep Voice pane permanently locked on the left */
@media (min-width: 720px), (orientation: landscape) and (min-width: 600px) and (max-height: 560px) {
  .app-body {
    grid-template-columns:minmax(290px, 340px) 1fr;
    grid-template-rows:1fr;
  }
  .voice-control {
    display:grid !important;
    border-right:1px solid var(--pi-border-muted);
    padding:20px 24px;
  }
  .console-pane { padding:18px; }
  .activity { margin-bottom:auto; }
  #settings-back { display:none !important; }
  #settings-close { display:inline-flex; }
}

@media (min-width: 720px) and (min-height: 561px) {
  #voice { width:148px; height:148px; }
  #voice svg { width:48px; height:48px; }
}

@media (max-height: 560px) {
  .voice-control { padding:10px 16px; }
  .voice-top { padding-bottom:12px; }
  .voice-bottom { padding-top:12px; gap:8px; }
  .mic-shell { padding:8px; }
  #voice { width:104px; height:104px; }
  #voice svg { width:34px; height:34px; }
  .activity { max-height:112px; }
}

@keyframes spin { to { transform:rotate(360deg); } }
@keyframes breathe {
  0%, 100% { transform:scale(1); opacity:.55; }
  50% { transform:scale(1.06); opacity:1; }
}
@media (prefers-reduced-motion: reduce) {
  #voice, .mic-ring { transition:none; }
  #voice[aria-busy="true"]::after { animation:none; border-color:var(--pi-accent); }
  #voice[aria-pressed="true"] + .mic-ring { animation:none; }
}
`;
