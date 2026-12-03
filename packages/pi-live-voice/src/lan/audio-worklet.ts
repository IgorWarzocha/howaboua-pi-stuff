export const LAN_VOICE_AUDIO_WORKLET = String.raw`
const TARGET_RATE = 24000;
const CAPTURE_FRAME_SAMPLES = 480;
const PLAYBACK_START_SAMPLES = 1440;
const PLAYBACK_INITIAL_SAMPLES = 6000;
// Providers can send multiple seconds in one burst. Never trim a normal burst to the jitter buffer.
const PLAYBACK_LIMIT_SAMPLES = TARGET_RATE * 60;

class PiLanVoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capturePosition = 1;
    this.capturePrevious = 0;
    this.capture = new Int16Array(CAPTURE_FRAME_SAMPLES);
    this.captureLength = 0;
    this.captureEpoch = 0;
    this.inputMuted = false;
    this.playback = new Float32Array(PLAYBACK_INITIAL_SAMPLES);
    this.playbackRead = 0;
    this.playbackLength = 0;
    this.playing = false;
    this.playbackPhase = 0;
    this.speakerSuppressed = false;
    this.drain = undefined;
    this.port.onmessage = (event) => this.handleMessage(event.data);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    if (!this.inputMuted && input?.[0]) this.captureInput(input);
    const output = outputs[0]?.[0];
    if (output) this.renderPlayback(output);
    if (output && this.drain && !this.playing && this.playbackLength === 0) {
      this.port.postMessage({ type:'rendered', id:this.drain, endTime:(currentFrame + output.length) / sampleRate });
      this.drain = undefined;
    }
    return true;
  }

  captureInput(channels) {
    const inputLength = channels[0].length;
    const mono = new Float32Array(inputLength + 1);
    mono[0] = this.capturePrevious;
    for (let index = 0; index < inputLength; index++) {
      let sample = 0;
      for (const channel of channels) sample += channel[index] || 0;
      mono[index + 1] = sample / channels.length;
    }
    const step = sampleRate / TARGET_RATE;
    while (this.capturePosition < mono.length - 1) {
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
    this.capturePrevious = mono[mono.length - 1];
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
        this.resetPlayback();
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

  clearPlayback() {
    this.playbackRead = 0;
    this.playbackLength = 0;
    this.playing = false;
    this.playbackPhase = 0;
  }

  resetPlayback() {
    this.drain = undefined;
    this.clearPlayback();
  }

  renderPlayback(output) {
    output.fill(0);
    if (!this.playing) {
      if (this.playbackLength === 0 || (!this.drain && this.playbackLength < PLAYBACK_START_SAMPLES)) return;
      this.playing = true;
      this.playbackPhase = 0;
    }
    const step = TARGET_RATE / sampleRate;
    for (let index = 0; index < output.length; index++) {
      const current = this.playback[this.playbackRead];
      const next = this.playbackLength > 1 ? this.playback[(this.playbackRead + 1) % this.playback.length] : current;
      output[index] = current + (next - current) * this.playbackPhase;
      this.playbackPhase += step;
      while (this.playbackPhase >= 1) {
        this.playbackPhase -= 1;
        this.shiftPlayback();
        if (this.playbackLength === 0) {
          this.playing = false;
          return;
        }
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
