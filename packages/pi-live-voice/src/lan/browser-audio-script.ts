export const LAN_VOICE_BROWSER_AUDIO_SCRIPT = String.raw`
function createAudioController({ container, button, muteButton, speakerButton, resumeButton, cancelDictationButton, dictationPreview, audioState, audioDetail, modeButtons, composer, client }) {
  let selectedMode = 'conversation';

  const setStatus = (title, message = '') => { audioState.textContent = title; audioDetail.textContent = message; };
  const render = (audio) => {
    const active = audio.active;
    const busy = audio.busy;
    const mode = active || busy ? audio.mode : selectedMode;
    button.disabled = false;
    button.dataset.mode = mode;
    button.setAttribute('aria-busy', String(busy));
    button.setAttribute('aria-pressed', String(active));
    let buttonLabel = active ? (mode === 'dictation' ? 'Finish dictation' : 'Stop voice') : (mode === 'dictation' ? 'Start dictation' : 'Start voice');
    if (audio.state === 'takeover') buttonLabel = 'Stop voice';
    else if (busy && mode === 'conversation') buttonLabel = 'Cancel voice connection';
    button.setAttribute('aria-label', buttonLabel);
    button.title = buttonLabel;

    if (container) {
      let visualState = 'idle';
      if (audio.state === 'error') visualState = 'error';
      else if (active && mode === 'dictation') visualState = 'dictate';
      else if (active && mode === 'conversation') visualState = 'live';
      container.dataset.voiceState = visualState;
    }

    const muteLabel = audio.muted ? 'Unmute microphone' : 'Mute microphone';
    muteButton.hidden = mode !== 'conversation' || !active;
    muteButton.disabled = busy || !active || mode !== 'conversation';
    muteButton.setAttribute('aria-pressed', String(audio.muted));
    muteButton.setAttribute('aria-label', muteLabel);
    muteButton.title = muteLabel;

    if (speakerButton) {
      const speakerLabel = audio.speakerSilenced ? 'Restore browser speaker' : 'Silence browser speaker';
      speakerButton.hidden = mode !== 'conversation' || !active;
      speakerButton.disabled = busy || !active || mode !== 'conversation';
      speakerButton.setAttribute('aria-pressed', String(audio.speakerSilenced));
      speakerButton.setAttribute('aria-label', speakerLabel);
      speakerButton.title = speakerLabel;
    }

    if (resumeButton) {
      resumeButton.hidden = !audio.audioBlocked;
      resumeButton.disabled = !audio.audioBlocked;
    }

    const dictating = mode === 'dictation' && (active || busy);
    if (cancelDictationButton) {
      cancelDictationButton.hidden = !dictating;
      cancelDictationButton.disabled = !dictating;
    }
    if (dictationPreview) {
      const partial = dictating && typeof audio.dictationPartial === 'string' ? audio.dictationPartial.trim() : '';
      dictationPreview.hidden = !partial;
      dictationPreview.textContent = partial;
    }

    modeButtons.forEach((item) => {
      item.disabled = busy || active;
      item.setAttribute('aria-pressed', String(item.dataset.mode === selectedMode));
    });
    const labels = {
      idle: mode === 'dictation' ? 'Ready to dictate' : 'Ready',
      opening:'Opening microphone…', connecting:'Connecting…', summarizing:'Summarizing…',
      listening:'Listening', recording:'Recording', muted:'Muted', transcribing:'Transcribing…',
      replaced:'Moved to another device', error:'Could not start',
      takeover:'Switching session…',
      reconnecting:'Reconnecting…',
      'transfer-ended':'Transferred session ended',
    };
    setStatus(labels[audio.state] || audio.state, audio.detail || '');
  };

  client.on('audio', render);
  button.addEventListener('click', () => {
    const audio = client.audio.state;
    if (audio.active || audio.busy) client.audio.stop(composer.snapshot());
    else void client.audio.start(selectedMode);
  });
  muteButton.addEventListener('click', () => client.audio.setMuted(!client.audio.state.muted));
  speakerButton?.addEventListener('click', () => client.audio.setSpeakerSilenced(!client.audio.state.speakerSilenced));
  resumeButton?.addEventListener('click', () => { void client.audio.resumeAudio(); });
  cancelDictationButton?.addEventListener('click', () => client.audio.cancel());
  modeButtons.forEach((item) => item.addEventListener('click', () => {
    if (client.audio.state.active || client.audio.state.busy) return;
    selectedMode = item.dataset.mode;
    render({ ...client.audio.state, mode:selectedMode });
  }));
  render(client.audio.state);

  return {};
}
`;
