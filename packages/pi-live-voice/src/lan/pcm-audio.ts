import type { AudioCallbacks, RealtimeAudio } from "../shared/pcm-audio.ts";
import type { LanAudioSink } from "./bridge.ts";

/** The browser owns the devices. A retained handoff channel can reopen PCM after Stop. */
export class LanPcmAudio implements RealtimeAudio {
	private callbacks: AudioCallbacks | undefined;
	private muted = false;
	private readonly sink: LanAudioSink | undefined;
	private readonly onMute: ((muted: boolean) => void) | undefined;
	private readonly onClose: (() => void) | undefined;

	constructor(options?: {
		sink: LanAudioSink;
		onMute?(muted: boolean): void;
		onClose?(): void;
	}) {
		this.sink = options?.sink;
		this.onMute = options?.onMute;
		this.onClose = options?.onClose;
	}

	async start(callbacks: AudioCallbacks): Promise<void> {
		this.callbacks = callbacks;
	}

	pushAudio(pcm: Buffer): void {
		if (!this.muted) this.callbacks?.onAudio(pcm);
	}

	play(pcm: Buffer): void {
		if (this.callbacks) this.sink?.play(pcm);
	}

	clear(): void {
		if (this.callbacks) this.sink?.clear();
	}

	async drain(): Promise<void> {
		if (this.callbacks) await this.sink?.drain();
	}

	setMuted(muted: boolean): void {
		if (this.muted === muted) return;
		this.muted = muted;
		this.onMute?.(muted);
	}

	async close(): Promise<void> {
		if (!this.callbacks) return;
		this.clear();
		this.callbacks = undefined;
		this.onClose?.();
	}
}
