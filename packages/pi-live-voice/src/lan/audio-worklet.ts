export const LAN_VOICE_AUDIO_WORKLET = String.raw`
const TARGET_RATE = 24000;
const CAPTURE_FRAME_SAMPLES = 480;
const PLAYBACK_INITIAL_SAMPLES = 6000;
// Providers can send multiple seconds in one burst. Never trim a normal burst to the jitter buffer.
const PLAYBACK_LIMIT_SAMPLES = TARGET_RATE * 60;
// Small jitter cushions (60ms start / 40ms post-underrun) prevent micro-dropouts over LAN/Wi-Fi
// without noticeable turn-taking latency; bypassed immediately when draining.
const PLAYBACK_START_SAMPLES = TARGET_RATE * 0.06;
const PLAYBACK_RECOVERY_SAMPLES = TARGET_RATE * 0.04;
const PLAYBACK_START_MAX_WAIT_SECONDS = 0.09;
const PLAYBACK_RECOVERY_MAX_WAIT_SECONDS = 0.06;
const FADE_DURATION_SECONDS = 0.003;

class PiLanVoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capturePosition = 1;
    this.capturePrevious = 0;
    this.capture = new Int16Array(CAPTURE_FRAME_SAMPLES);
    this.captureLength = 0;
    this.captureEpoch = 0;
    this.captureMono = new Float32Array(129);
    this.inputMuted = false;
    this.playback = new Float32Array(PLAYBACK_INITIAL_SAMPLES);
    this.playbackRead = 0;
    this.playbackLength = 0;
    this.playing = false;
    this.recovering = false;
    this.idleSamples = 0;
    this.prebufferWaitSamples = 0;
    this.playbackPhase = 0;
    this.playbackPrev = 0;
    this.hasPlaybackPrev = false;
    this.lastOutput = 0;
    this.fadeSamples = Math.max(16, Math.round(sampleRate * FADE_DURATION_SECONDS));
    this.fadeInRemaining = 0;
    this.fadeInStart = 0;
    this.fadeOutRemaining = 0;
    this.fadeOutStart = 0;
    this.speakerSuppressed = false;
    this.drain = undefined;
    this.port.onmessage = (event) => this.handleMessage(event.data);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    if (!this.inputMuted && input?.[0]) this.captureInput(input);
    const output = outputs[0]?.[0];
    if (output) this.renderPlayback(output);
    if (output && this.drain && !this.playing && this.playbackLength === 0 && this.fadeOutRemaining === 0) {
      this.port.postMessage({ type:'rendered', id:this.drain, endTime:(currentFrame + output.length) / sampleRate });
      this.drain = undefined;
    }
    return true;
  }

  captureInput(channels) {
    const inputLength = channels[0].length;
    const monoLength = inputLength + 1;
    if (this.captureMono.length < monoLength) this.captureMono = new Float32Array(monoLength);
    const mono = this.captureMono;
    mono[0] = this.capturePrevious;
    for (let index = 0; index < inputLength; index++) {
      let sample = 0;
      for (const channel of channels) sample += channel[index] || 0;
      mono[index + 1] = sample / channels.length;
    }
    const step = sampleRate / TARGET_RATE;
    while (this.capturePosition < monoLength - 1) {
      const base = Math.floor(this.capturePosition);
      const fraction = this.capturePosition - base;
      const sample = mono[base] + (mono[base + 1] - mono[base]) * fraction;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.capture[this.captureLength++] = clamped < 0 ? clamped * 32768 : clamped * 32767;
      this.capturePosition += step;
      if (this.captureLength === CAPTURE_FRAME_SAMPLES) {
        const frame = this.capture.buffer;
        this.port.postMessage({ type:'capture', epoch:this.captureEpoch, pcm:frame }, [frame]);
        this.capture = new Int16Array(CAPTURE_FRAME_SAMPLES);
        this.captureLength = 0;
      }
    }
    this.capturePosition -= inputLength;
    this.capturePrevious = mono[monoLength - 1];
  }

  handleMessage(value) {
    if (value?.type === 'clear') {
      this.clearPlayback();
      return;
    }
    if (value?.type === 'drain' && typeof value.id === 'string') {
      this.drain = value.id;
      return;
    }
    if (value?.type === 'input_muted' && typeof value.muted === 'boolean' && Number.isSafeInteger(value.epoch)) {
      this.captureEpoch = value.epoch;
      this.inputMuted = value.muted;
      this.resetCapture();
      return;
    }
    if (value?.type === 'speaker_suppressed' && typeof value.suppressed === 'boolean') {
      if (this.speakerSuppressed !== value.suppressed) {
        this.speakerSuppressed = value.suppressed;
        this.clearPlayback();
      }
      return;
    }
    this.queuePlayback(value);
  }

  resetCapture() {
    this.capturePosition = 1;
    this.capturePrevious = 0;
    this.capture = new Int16Array(CAPTURE_FRAME_SAMPLES);
    this.captureLength = 0;
  }

  queuePlayback(value) {
    if (this.speakerSuppressed) return;
    if (!(value instanceof ArrayBuffer) || value.byteLength === 0 || value.byteLength % 2 !== 0) return;
    const samples = new Int16Array(value);
    const required = this.playbackLength + samples.length;
    if (required > PLAYBACK_LIMIT_SAMPLES) {
      this.port.postMessage({ type:'playback_overflow' });
      return;
    }
    if (required > this.playback.length) {
      const capacity = Math.min(PLAYBACK_LIMIT_SAMPLES, Math.max(required, this.playback.length * 2));
      const next = new Float32Array(capacity);
      const tail = Math.min(this.playbackLength, this.playback.length - this.playbackRead);
      next.set(this.playback.subarray(this.playbackRead, this.playbackRead + tail));
      next.set(this.playback.subarray(0, this.playbackLength - tail), tail);
      this.playback = next;
      this.playbackRead = 0;
    }
    for (const sample of samples) {
      this.playback[(this.playbackRead + this.playbackLength) % this.playback.length] = sample / (sample < 0 ? 32768 : 32767);
      this.playbackLength += 1;
    }
  }

  beginFadeOut() {
    if (Math.abs(this.lastOutput) > 1e-5) {
      this.fadeOutStart = this.lastOutput;
      this.fadeOutRemaining = this.fadeSamples;
    } else {
      this.lastOutput = 0;
      this.fadeOutRemaining = 0;
    }
    this.fadeInRemaining = 0;
  }

  clearPlayback() {
    this.playbackRead = 0;
    this.playbackLength = 0;
    this.playing = false;
    this.recovering = false;
    this.idleSamples = 0;
    this.prebufferWaitSamples = 0;
    this.playbackPhase = 0;
    this.playbackPrev = 0;
    this.hasPlaybackPrev = false;
    this.beginFadeOut();
  }

  renderFadeOut(output, startIndex) {
    let index = startIndex;
    while (index < output.length && this.fadeOutRemaining > 0) {
      this.fadeOutRemaining -= 1;
      const sample = this.fadeOutStart * (this.fadeOutRemaining / this.fadeSamples);
      output[index++] = sample;
      this.lastOutput = sample;
    }
    if (this.fadeOutRemaining === 0) this.lastOutput = 0;
  }

  renderPlayback(output) {
    output.fill(0);
    if (!this.playing) {
      if (this.playbackLength === 0) {
        this.prebufferWaitSamples = 0;
        if (this.recovering) {
          this.idleSamples += output.length;
          if (this.idleSamples >= sampleRate * 0.5) {
            this.recovering = false;
            this.idleSamples = 0;
          }
        }
        if (this.fadeOutRemaining > 0) this.renderFadeOut(output, 0);
        return;
      }
      this.idleSamples = 0;
      const targetSamples = this.recovering ? PLAYBACK_RECOVERY_SAMPLES : PLAYBACK_START_SAMPLES;
      const maxWait = Math.round(
        sampleRate * (this.recovering ? PLAYBACK_RECOVERY_MAX_WAIT_SECONDS : PLAYBACK_START_MAX_WAIT_SECONDS),
      );
      if (!this.drain && this.playbackLength < targetSamples && this.prebufferWaitSamples < maxWait) {
        this.prebufferWaitSamples += output.length;
        if (this.fadeOutRemaining > 0) this.renderFadeOut(output, 0);
        return;
      }
      this.playing = true;
      this.recovering = false;
      this.prebufferWaitSamples = 0;
      this.fadeOutRemaining = 0;
      this.fadeInStart = this.lastOutput;
      this.fadeInRemaining = this.fadeSamples;
      this.playbackPrev = this.shiftPlayback();
      this.hasPlaybackPrev = true;
      this.playbackPhase = 0;
    }
    const step = TARGET_RATE / sampleRate;
    for (let index = 0; index < output.length; index++) {
      while (this.playbackPhase >= 1 && this.playbackLength > 0) {
        this.playbackPhase -= 1;
        this.playbackPrev = this.shiftPlayback();
      }
      if (this.playbackLength === 0) {
        if (this.drain && this.hasPlaybackPrev && this.playbackPhase < 1) {
          let sample = this.playbackPrev;
          if (this.fadeInRemaining > 0) {
            const gain = 1 - this.fadeInRemaining / this.fadeSamples;
            this.fadeInRemaining -= 1;
            sample = this.fadeInStart * (1 - gain) + sample * gain;
          }
          output[index] = sample;
          this.lastOutput = sample;
          this.playbackPhase += step;
          if (this.playbackPhase >= 1) {
            this.hasPlaybackPrev = false;
            this.playing = false;
            this.recovering = false;
            this.playbackPhase = 0;
            this.beginFadeOut();
            this.renderFadeOut(output, index + 1);
            return;
          }
          continue;
        }
        this.playing = false;
        this.recovering = !this.drain;
        this.prebufferWaitSamples = 0;
        this.hasPlaybackPrev = false;
        this.playbackPhase = 0;
        this.beginFadeOut();
        this.renderFadeOut(output, index);
        return;
      }
      const next = this.playback[this.playbackRead];
      let sample = this.playbackPrev + (next - this.playbackPrev) * this.playbackPhase;
      if (this.fadeInRemaining > 0) {
        const gain = 1 - this.fadeInRemaining / this.fadeSamples;
        this.fadeInRemaining -= 1;
        sample = this.fadeInStart * (1 - gain) + sample * gain;
      }
      output[index] = sample;
      this.lastOutput = sample;
      this.playbackPhase += step;
      while (this.playbackPhase >= 1) {
        this.playbackPhase -= 1;
        this.playbackPrev = this.shiftPlayback();
        if (this.playbackLength === 0) break;
      }
    }
  }

  shiftPlayback() {
    if (this.playbackLength === 0) return 0;
    const sample = this.playback[this.playbackRead] || 0;
    this.playbackRead = (this.playbackRead + 1) % this.playback.length;
    this.playbackLength -= 1;
    return sample;
  }
}

registerProcessor('pi-lan-voice', PiLanVoiceProcessor);
`;
