import { OPENAI_VOICE_MODEL_OPTIONS, VOICE_PROVIDER_LABELS } from "../types.ts";

export const LAN_VOICE_BROWSER_SETTINGS_SCRIPT = String.raw`
(() => {
  const panel = document.querySelector('#voice-settings');
  const form = document.querySelector('#settings-form');
  const fields = document.querySelector('#settings-fields');
  const status = document.querySelector('#settings-status');
  const reload = document.querySelector('#reload-settings');
  const geminiFields = [...form.querySelectorAll('[data-gemini-key]')];
  const geminiActivity = document.querySelector('#setting-gemini-activity');
  const geminiAutomatic = document.querySelector('#setting-gemini-automatic');
  const geminiAutomaticFields = geminiAutomatic.querySelectorAll('[data-gemini-key]');
  const openaiSwitches = ['autoResumeRealtime', 'refreshRealtimeAfterCompaction', 'forwardReasoningSummaries'];
  const voiceModels = ${JSON.stringify(OPENAI_VOICE_MODEL_OPTIONS)};
  const providerLabels = ${JSON.stringify(VOICE_PROVIDER_LABELS)};
  let loaded = false;
  let busy = false;
  const request = async (options) => {
    const response = await fetch('/api/settings', options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load settings');
    return result;
  };
  const fillSelect = (name, choices, current) => {
    const select = form.elements.namedItem(name);
    if (!select) return;
    select.replaceChildren(...choices.map((choice) => {
      const option = document.createElement('option');
      option.value = choice.value;
      option.textContent = choice.label;
      return option;
    }));
    select.value = current;
  };
  const fillModelList = (id, choices) => {
    document.getElementById(id).replaceChildren(...choices.map((choice) => {
      const option = document.createElement('option');
      option.value = choice.value;
      if (choice.label) option.label = choice.label;
      return option;
    }));
  };
  const modelId = (model) => model.provider + '/' + model.modelId;
  const openaiContextValue = (value) => {
    const id = value.trim();
    if (id === 'off') return null;
    if (id === 'current') return id;
    const slash = id.indexOf('/');
    return slash > 0 ? {provider: id.slice(0, slash), modelId: id.slice(slash + 1)} : id;
  };
  const updateProviderVisibility = () => {
    const provider = form.elements.namedItem('provider').value;
    for (const element of form.querySelectorAll('[data-provider-section]')) {
      element.hidden = element.dataset.providerSection !== provider;
    }
    updateOpenAIModelVisibility();
    updateGeminiActivityVisibility();
  };
  const updateOpenAIModelVisibility = () => {
    const provider = form.elements.namedItem('provider').value;
    if (provider !== 'openai') return;
    const selected = form.elements.namedItem('model').value;
    const kind = voiceModels[selected]?.kind || 'codex';
    const apiModel = kind !== 'codex';
    for (const element of form.querySelectorAll('[data-codex-voice]')) element.hidden = apiModel;
    for (const element of form.querySelectorAll('[data-api-live-voice]')) element.hidden = !apiModel;
    for (const element of form.querySelectorAll('[data-realtime-voice]')) element.hidden = kind !== 'realtime';
    for (const element of form.querySelectorAll('[data-task-delegation]')) element.hidden = kind === 'realtime';
    document.querySelector('#setting-model-requirement').textContent = apiModel
      ? 'Uses the named Pi provider\'s API key and endpoint. API usage is billed separately; a ChatGPT login is not an API key.'
      : 'Uses your OpenAI Codex login in Pi.';
  };
  const updateGeminiActivityVisibility = () => {
    geminiAutomatic.hidden = geminiActivity.value === 'manual';
    const geminiSelected = form.elements.namedItem('provider').value === 'gemini';
    for (const field of geminiAutomaticFields) field.disabled = !geminiSelected || geminiAutomatic.hidden;
  };
  form.elements.namedItem('provider').addEventListener('change', updateProviderVisibility);
  form.elements.namedItem('model').addEventListener('change', updateOpenAIModelVisibility);
  geminiActivity.addEventListener('change', updateGeminiActivityVisibility);

  const display = (data) => {
    fillSelect('provider', data.providers.map((p) => ({ value:p, label:providerLabels[p] })), data.provider);
    const textModels = data.contextModels.map((model) => ({ value: modelId(model) }));
    const off = { value: 'off', label: 'Off' };
    const current = { value: 'current', label: 'Current Pi model' };
    fillModelList('openai-context-models', [{ value: 'current', label: 'Default' }, off, ...textModels]);
    fillModelList('context-models', [current, off, ...textModels]);
    fillModelList('task-models', [{ value: 'default', label: 'Default' }, current, ...textModels]);

    // OpenAI settings
    const openai = data.openai;
    fillSelect('model', openai.voiceModels.map((model) => ({ value:model, label:voiceModels[model].label })), openai.config.model);
    form.elements.namedItem('apiProvider').value = openai.config.apiProvider;
    fillSelect('realtimeVoice', openai.realtimeVoices.map((voice) => ({ value:voice, label:voice })), openai.config.realtimeVoice);
    fillSelect('realtimeAlternateVoice', openai.realtimeVoices.map((voice) => ({ value:voice, label:voice })), openai.config.realtimeAlternateVoice);
    form.elements.namedItem('webSearch').checked = openai.config.webSearch;
    document.querySelector('#setting-web-search-requirement').textContent = data.webSearchAvailable === false
      ? 'Web Run is not loaded. Load the Web Run extension in Pi and set up its account, or leave search off.'
      : 'Requires the Web Run extension and its account setup.';
    fillSelect('v3Voice', openai.voices.map((voice) => ({ value:voice, label:voice })), openai.config.v3Voice);
    fillSelect('v3AlternateVoice', openai.voices.map((voice) => ({ value:voice, label:voice })), openai.config.v3AlternateVoice);
    const currentOpenAIContext = openai.config.contextModel;
    form.elements.namedItem('contextModel').value = currentOpenAIContext === null
      ? 'off' : currentOpenAIContext === 'current' ? 'current' : modelId(currentOpenAIContext);
    fillSelect('contextReasoning', openai.contextReasoningLevels.map((level) => ({ value:level, label:level })), openai.config.contextReasoning);
    form.elements.namedItem('taskDelegationModel').value = openai.config.taskDelegationModel;
    fillSelect('taskDelegationReasoning', openai.contextReasoningLevels.map((level) => ({ value:level, label:level })), openai.config.taskDelegationReasoning);
    form.elements.namedItem('delegationAcknowledgements').checked = openai.config.delegationAcknowledgements;
    for (const key of openaiSwitches) form.elements.namedItem(key).checked = openai.config[key];

    // Grok settings
    const grok = data.grok;
    fillSelect('grokAccess', [{ value:'oauth', label:'xAI OAuth' }, { value:'api_key', label:'xAI API key' }], grok.config.access);
    const grokModels = grok.models.includes(grok.config.model) ? grok.models : [grok.config.model, ...grok.models];
    fillSelect('grokModel', grokModels.map((m) => ({ value:m, label:m })), grok.config.model);
    const grokVoices = grok.voices.includes(grok.config.voice) ? grok.voices : [grok.config.voice, ...grok.voices];
    fillSelect('grokVoice', grokVoices.map((v) => ({ value:v, label:v })), grok.config.voice);
    const grokAltVoices = grok.voices.includes(grok.config.alternateVoice) ? grok.voices : [grok.config.alternateVoice, ...grok.voices];
    fillSelect('grokAlternateVoice', grokAltVoices.map((v) => ({ value:v, label:v })), grok.config.alternateVoice);
    const grokSpeeds = grok.speeds.includes(grok.config.speed) ? grok.speeds : [grok.config.speed, ...grok.speeds];
    fillSelect('grokSpeed', grokSpeeds.map((s) => ({ value:String(s), label:s + 'x' })), String(grok.config.speed));
    form.elements.namedItem('grokSilenceSeconds').value = String(grok.config.silenceSeconds);
    form.elements.namedItem('grokLanguage').value = grok.config.language;
    fillSelect('grokReasoning', [{ value:'high', label:'high' }, { value:'none', label:'none' }], grok.config.reasoning);
    form.elements.namedItem('grokWebSearch').checked = grok.config.webSearch;
    form.elements.namedItem('grokAutoResume').checked = grok.config.autoResume;
    form.elements.namedItem('grokContextModel').value = grok.config.contextModel;
    fillSelect('grokContextReasoning', grok.contextReasoningLevels.map((l) => ({ value:l, label:l })), grok.config.contextReasoning);
    for (const field of geminiFields) field.value = data.gemini.config[field.dataset.geminiKey] ?? '';

    updateProviderVisibility();
    document.querySelector('#settings-scope').textContent = 'Save location: ' + data.scope;
    loaded = true;
  };
  const setBusy = (value) => {
    busy = value;
    fields.disabled = value || !loaded;
    reload.disabled = value;
    form.setAttribute('aria-busy', String(value));
  };
  const load = async () => {
    if (busy) return;
    setBusy(true);
    status.textContent = 'Loading settings…';
    try {
      display(await request());
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message + '. Tap Reload settings to retry.';
    } finally { setBusy(false); }
  };
  panel.addEventListener('toggle', () => { if (panel.open && !loaded) void load(); });
  reload.addEventListener('click', () => { void load(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !loaded) return;
    const provider = form.elements.namedItem('provider').value;
    const payload = { provider };
    if (provider === 'openai') {
      const openaiPatch = {
        model: form.elements.namedItem('model').value,
        contextModel: openaiContextValue(form.elements.namedItem('contextModel').value),
        contextReasoning: form.elements.namedItem('contextReasoning').value,
      };
      const kind = voiceModels[openaiPatch.model].kind;
      if (kind !== 'realtime') {
        openaiPatch.taskDelegationModel = form.elements.namedItem('taskDelegationModel').value;
        openaiPatch.taskDelegationReasoning = form.elements.namedItem('taskDelegationReasoning').value;
      }
      if (kind === 'codex') {
        openaiPatch.delegationAcknowledgements = form.elements.namedItem('delegationAcknowledgements').checked;
        openaiPatch.v3Voice = form.elements.namedItem('v3Voice').value;
        openaiPatch.v3AlternateVoice = form.elements.namedItem('v3AlternateVoice').value;
      } else {
        openaiPatch.realtimeVoice = form.elements.namedItem('realtimeVoice').value;
        openaiPatch.realtimeAlternateVoice = form.elements.namedItem('realtimeAlternateVoice').value;
        openaiPatch.apiProvider = form.elements.namedItem('apiProvider').value;
        if (kind === 'realtime') openaiPatch.webSearch = form.elements.namedItem('webSearch').checked;
      }
      for (const key of openaiSwitches) openaiPatch[key] = form.elements.namedItem(key).checked;
      payload.openai = openaiPatch;
    } else if (provider === 'grok') {
      const silenceRaw = Number(form.elements.namedItem('grokSilenceSeconds').value);
      const speedRaw = Number(form.elements.namedItem('grokSpeed').value);
      payload.grok = {
        access: form.elements.namedItem('grokAccess').value,
        model: form.elements.namedItem('grokModel').value,
        voice: form.elements.namedItem('grokVoice').value,
        alternateVoice: form.elements.namedItem('grokAlternateVoice').value,
        speed: speedRaw,
        silenceSeconds: silenceRaw,
        language: form.elements.namedItem('grokLanguage').value,
        reasoning: form.elements.namedItem('grokReasoning').value,
        webSearch: form.elements.namedItem('grokWebSearch').checked,
        autoResume: form.elements.namedItem('grokAutoResume').checked,
        contextModel: form.elements.namedItem('grokContextModel').value,
        contextReasoning: form.elements.namedItem('grokContextReasoning').value,
      };
    } else {
      payload.gemini = Object.fromEntries(
        geminiFields.filter((field) => !field.disabled).map((field) => [
          field.dataset.geminiKey,
          field.type === 'number' ? (field.value === '' ? null : field.valueAsNumber) : field.value,
        ]),
      );
    }
    setBusy(true);
    status.textContent = 'Saving settings…';
    try {
      display(await request({ method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify(payload) }));
      status.textContent = 'Saved for the next call. The current call was not restarted.';
    } catch (error) { status.textContent = error.message + '. Your edits are still here; retry Save settings.'; }
    finally { setBusy(false); }
  });
})();
`;
