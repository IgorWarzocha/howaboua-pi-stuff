import { OPENAI_VOICE_MODEL_OPTIONS, VOICE_PROVIDER_LABELS } from "../types.ts";
import { LAN_VOICE_PROVIDER_ICONS } from "./web-ui-icons.ts";

export const LAN_VOICE_BROWSER_SETTINGS_SCRIPT = String.raw`
(() => {
  const shell = document.querySelector('#app-shell');
  const settingsToggle = document.querySelector('#settings-toggle');
  const settingsBack = document.querySelector('#settings-back');
  const settingsClose = document.querySelector('#settings-close');
  const providerChip = document.querySelector('#provider-chip');
  const chipIcon = document.querySelector('#chip-icon');
  const chipLabel = document.querySelector('#chip-label');
  const tabs = [...document.querySelectorAll('#voice-settings [role="tab"]')];
  const tabProvider = document.querySelector('#tab-provider');
  const tabContext = document.querySelector('#tab-context');
  const panelProvider = document.querySelector('#panel-provider');
  const panelContext = document.querySelector('#panel-context');
  const form = document.querySelector('#settings-form');
  const fields = document.querySelector('#settings-fields');
  const status = document.querySelector('#settings-status');
  const reload = document.querySelector('#reload-settings');
  const saveButton = document.querySelector('#save-settings');
  const providerChoices = [...form.querySelectorAll('[data-provider-choice]')];
  const providerRadios = [...form.querySelectorAll('input[name="provider"]')];
  const openaiAuthNote = document.querySelector('#openai-auth-note');
  const geminiFields = [...form.querySelectorAll('[data-gemini-key]')];
  const geminiActivity = document.querySelector('#setting-gemini-activity');
  const geminiAutomatic = document.querySelector('#setting-gemini-automatic');
  const geminiAutomaticFields = geminiAutomatic.querySelectorAll('[data-gemini-key]');
  const contextModelSelect = form.elements.namedItem('contextModel');
  const refreshCompactionInput = form.elements.namedItem('refreshAfterCompaction');
  const voiceModels = ${JSON.stringify(OPENAI_VOICE_MODEL_OPTIONS)};
  const providerLabels = ${JSON.stringify(VOICE_PROVIDER_LABELS)};
  const providerIcons = ${JSON.stringify(LAN_VOICE_PROVIDER_ICONS)};

  let loaded = false;
  let busy = false;
  let settingsOpen = false;
  let activeTab = 'provider';
  let scopeLabel = '';

  const setStatus = (message, tone = '') => {
    status.textContent = message;
    if (tone) status.dataset.tone = tone;
    else delete status.dataset.tone;
    if (tone === 'error') status.title = message;
    else if (scopeLabel) status.title = 'Save location: ' + scopeLabel;
    else status.title = '';
  };

  const setSettingsOpen = (open, tab) => {
    settingsOpen = open;
    if (tab) setTab(tab);
    shell.dataset.settingsOpen = String(open);
    settingsToggle.setAttribute('aria-pressed', String(open));
    settingsToggle.setAttribute('aria-expanded', String(open));
    if (open && !loaded && !busy) void load();
  };

  const setTab = (tab) => {
    activeTab = tab === 'context' ? 'context' : 'provider';
    const isProvider = activeTab === 'provider';
    tabProvider.setAttribute('aria-selected', String(isProvider));
    tabProvider.tabIndex = isProvider ? 0 : -1;
    tabContext.setAttribute('aria-selected', String(!isProvider));
    tabContext.tabIndex = isProvider ? -1 : 0;
    panelProvider.hidden = !isProvider;
    panelContext.hidden = isProvider;
  };

  const getProvider = () => providerRadios.find((radio) => radio.checked)?.value || providerRadios[0]?.value || 'openai';
  const setProvider = (value) => {
    for (const radio of providerRadios) radio.checked = radio.value === value;
  };

  const updateProviderChip = (data) => {
    const provider = data.provider;
    const label = providerLabels[provider] || provider;
    let voice = '';
    if (provider === 'gemini') {
      voice = (data.gemini.config.voice || '').trim() || 'Zephyr';
    } else if (provider === 'grok') {
      voice = data.grok.config.voice || '';
    } else if (provider === 'openai') {
      const kind = voiceModels[data.openai.config.model]?.kind || 'codex';
      voice = kind === 'codex' ? data.openai.config.v3Voice : data.openai.config.realtimeVoice;
    }
    chipIcon.innerHTML = Object.hasOwn(providerIcons, provider) ? providerIcons[provider] : '';
    chipLabel.textContent = voice ? label + ' · ' + voice : label;
    providerChip.hidden = false;
  };

  const request = async (options) => {
    const response = await fetch('/api/settings', options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load settings');
    return result;
  };

  const fillSelect = (name, choices, current) => {
    const select = form.elements.namedItem(name);
    if (!select) return;
    const items = choices.some((choice) => choice.value === current) || !current
      ? choices
      : [...choices, { value: current, label: current + ' (saved)' }];
    select.replaceChildren(...items.map((choice) => {
      const option = document.createElement('option');
      option.value = choice.value;
      option.textContent = choice.label;
      return option;
    }));
    select.value = current;
  };

  const modelId = (model) => model.provider + '/' + model.modelId;

  const updateOpenAIModelVisibility = () => {
    if (getProvider() !== 'openai') return;
    const selected = form.elements.namedItem('model').value;
    const kind = voiceModels[selected]?.kind || 'codex';
    const apiModel = kind !== 'codex';
    for (const element of form.querySelectorAll('[data-codex-voice]')) element.hidden = apiModel;
    for (const element of form.querySelectorAll('[data-api-live-voice]')) element.hidden = !apiModel;
    for (const element of form.querySelectorAll('[data-realtime-voice]')) element.hidden = kind !== 'realtime';
    for (const element of form.querySelectorAll('[data-task-delegation]')) element.hidden = kind === 'realtime';
    openaiAuthNote.classList.toggle('ok', !apiModel);
    document.querySelector('#setting-model-requirement').textContent = apiModel
      ? 'Requires the named Pi provider\'s API key (billed separately; ChatGPT login does not cover API usage).'
      : 'Uses your OpenAI Codex login in Pi.';
  };

  const updateGeminiActivityVisibility = () => {
    geminiAutomatic.hidden = geminiActivity.value === 'manual';
    const geminiSelected = getProvider() === 'gemini';
    for (const field of geminiAutomaticFields) field.disabled = !geminiSelected || geminiAutomatic.hidden;
  };

  const updateProviderVisibility = () => {
    const provider = getProvider();
    for (const element of form.querySelectorAll('[data-provider-section]')) {
      const inactive = element.dataset.providerSection !== provider;
      element.hidden = inactive;
      for (const control of element.querySelectorAll('input, select, textarea')) {
        control.disabled = inactive;
      }
    }
    updateOpenAIModelVisibility();
    updateGeminiActivityVisibility();
  };

  const updateContextVisibility = () => {
    const off = contextModelSelect.value === 'off';
    refreshCompactionInput.disabled = off;
    if (off) refreshCompactionInput.checked = false;
  };

  settingsToggle.addEventListener('click', () => setSettingsOpen(!settingsOpen));
  providerChip.addEventListener('click', () => setSettingsOpen(true, 'provider'));
  settingsBack.addEventListener('click', () => setSettingsOpen(false));
  settingsClose.addEventListener('click', () => setSettingsOpen(false));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && settingsOpen) {
      setSettingsOpen(false);
      settingsToggle.focus();
    }
  });

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => setTab(tab === tabProvider ? 'provider' : 'context'));
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const next = tabs[(idx + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        next.focus();
        setTab(next === tabProvider ? 'provider' : 'context');
      }
    });
  });

  for (const radio of providerRadios) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      updateProviderVisibility();
    });
  }
  form.elements.namedItem('model').addEventListener('change', updateOpenAIModelVisibility);
  geminiActivity.addEventListener('change', updateGeminiActivityVisibility);
  contextModelSelect.addEventListener('change', updateContextVisibility);

  fields.addEventListener('input', () => {
    if (loaded && !busy) setStatus('Unsaved changes');
  });
  fields.addEventListener('change', () => {
    if (loaded && !busy) setStatus('Unsaved changes');
  });

  const display = (data) => {
    const availableProviders = new Set(data.providers || []);
    for (const choice of providerChoices) {
      const id = choice.dataset.providerChoice;
      const enabled = availableProviders.has(id);
      choice.hidden = !enabled;
      const radio = choice.querySelector('input[type="radio"]');
      if (radio) radio.disabled = !enabled;
    }
    setProvider(data.provider);
    updateProviderChip(data);

    const textModels = data.contextModels.map((model) => {
      const value = modelId(model);
      return { value, label: value };
    });

    // Shared context settings
    const context = data.context.config;
    fillSelect('contextModel', [{ value: 'current', label: 'Current Pi model' }, { value: 'off', label: 'Off' }, ...textModels], context.model);
    fillSelect('contextReasoning', data.context.reasoningLevels.map((level) => ({ value: level, label: level })), context.reasoning);
    form.elements.namedItem('forwardReasoningSummaries').checked = context.forwardReasoningSummaries;
    refreshCompactionInput.checked = context.refreshAfterCompaction;
    updateContextVisibility();

    // OpenAI settings
    const openai = data.openai;
    fillSelect('model', openai.voiceModels.map((model) => ({ value:model, label:voiceModels[model].label })), openai.config.model);
    form.elements.namedItem('apiProvider').value = openai.config.apiProvider;
    fillSelect('realtimeVoice', openai.realtimeVoices.map((voice) => ({ value:voice, label:voice })), openai.config.realtimeVoice);
    fillSelect('realtimeAlternateVoice', openai.realtimeVoices.map((voice) => ({ value:voice, label:voice })), openai.config.realtimeAlternateVoice);
    form.elements.namedItem('webSearch').checked = openai.config.webSearch;
    document.querySelector('#setting-web-search-requirement').textContent = data.webSearchAvailable === false
      ? 'Web Run is not loaded in Pi.'
      : 'Requires the Web Run extension in Pi.';
    fillSelect('v3Voice', openai.voices.map((voice) => ({ value:voice, label:voice })), openai.config.v3Voice);
    fillSelect('v3AlternateVoice', openai.voices.map((voice) => ({ value:voice, label:voice })), openai.config.v3AlternateVoice);
    fillSelect('taskDelegationModel', [{ value: 'default', label: 'Default' }, { value: 'current', label: 'Current Pi model' }, ...textModels], openai.config.taskDelegationModel);
    fillSelect('taskDelegationReasoning', openai.contextReasoningLevels.map((level) => ({ value:level, label:level })), openai.config.taskDelegationReasoning);
    form.elements.namedItem('autoResumeRealtime').checked = openai.config.autoResumeRealtime;
    form.elements.namedItem('delegationAcknowledgements').checked = openai.config.delegationAcknowledgements;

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

    // Gemini settings
    for (const field of geminiFields) field.value = data.gemini.config[field.dataset.geminiKey] ?? '';

    scopeLabel = data.scope || '';
    updateProviderVisibility();
    loaded = true;
  };

  const setBusy = (value) => {
    busy = value;
    fields.disabled = value || !loaded;
    reload.disabled = value;
    saveButton.disabled = value || !loaded;
    form.setAttribute('aria-busy', String(value));
  };

  const load = async () => {
    if (busy) return;
    setBusy(true);
    setStatus('Loading…');
    try {
      display(await request());
      setStatus('Applies on next start');
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  reload.addEventListener('click', () => { void load(); });
  form.addEventListener('invalid', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    let switched = false;
    if (panelProvider.contains(target) && activeTab !== 'provider') {
      setTab('provider');
      switched = true;
    } else if (panelContext.contains(target) && activeTab !== 'context') {
      setTab('context');
      switched = true;
    }
    if (switched) requestAnimationFrame(() => { target.focus(); target.reportValidity(); });
  }, true);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !loaded) return;
    const provider = getProvider();
    const payload = {
      provider,
      context: {
        model: contextModelSelect.value,
        reasoning: form.elements.namedItem('contextReasoning').value,
        forwardReasoningSummaries: form.elements.namedItem('forwardReasoningSummaries').checked,
        refreshAfterCompaction: contextModelSelect.value !== 'off' && refreshCompactionInput.checked,
      },
    };
    if (provider === 'openai') {
      const openaiPatch = {
        model: form.elements.namedItem('model').value,
        autoResumeRealtime: form.elements.namedItem('autoResumeRealtime').checked,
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
    setStatus('Saving…');
    try {
      display(await request({ method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify(payload) }));
      setStatus('Saved · applies on next start', 'saved');
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      setBusy(false);
    }
  });

  void load();
})();
`;
