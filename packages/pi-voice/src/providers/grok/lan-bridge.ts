import { normalizeGrokVoiceSection } from "../../config/schema.ts";
import type {
	LanAudioSink,
	LanConversationHandle,
	LanDictationHandle,
	LanVoiceProviderBridge,
} from "../../lan/bridge.ts";
import type { GrokVoiceSection } from "../../types.ts";
import type { AudioCallbacks, RealtimeAudio } from "./audio.ts";
import type { GrokControls } from "./controls.ts";
import { validateAccess } from "./credentials.ts";

class GrokLanConversationAudio implements RealtimeAudio {
	private callbacks: AudioCallbacks | undefined;
	private closed = false;
	private muted = false;
	private readonly sink: LanAudioSink;
	private readonly onMuteChange: (muted: boolean) => void;
	private readonly onEnded: () => void;

	constructor(
		sink: LanAudioSink,
		onMuteChange: (muted: boolean) => void,
		onEnded: () => void,
	) {
		this.sink = sink;
		this.onMuteChange = onMuteChange;
		this.onEnded = onEnded;
	}

	async start(callbacks: AudioCallbacks): Promise<void> {
		if (this.closed) throw new Error("Browser audio connection closed");
		this.callbacks = callbacks;
	}

	pushAudio(pcm: Buffer): void {
		if (this.closed || this.muted) return;
		this.callbacks?.onAudio(pcm);
	}

	play(pcm: Buffer): void {
		if (this.closed) return;
		this.sink.play(pcm);
	}

	clear(): void {
		if (this.closed) return;
		this.sink.clear();
	}

	async drain(): Promise<void> {
		if (this.closed) return;
		await this.sink.drain();
	}

	setMuted(muted: boolean): void {
		if (this.muted === muted) return;
		this.muted = muted;
		this.onMuteChange(muted);
	}

	async close(): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		this.callbacks = undefined;
		this.onEnded();
	}
}

class GrokLanDictationAudio implements RealtimeAudio {
	private callbacks: AudioCallbacks | undefined;
	private closed = false;

	async start(callbacks: AudioCallbacks): Promise<void> {
		if (this.closed) throw new Error("Dictation audio closed");
		this.callbacks = callbacks;
	}

	pushAudio(pcm: Buffer): void {
		if (this.closed) return;
		this.callbacks?.onAudio(pcm);
	}

	play(_pcm: Buffer): void {}
	clear(): void {}
	async drain(): Promise<void> {}
	setMuted(_muted: boolean): void {}

	async close(): Promise<void> {
		this.closed = true;
		this.callbacks = undefined;
	}
}

export function createGrokLanBridge(options: {
	controls: GrokControls;
	getConfig(): GrokVoiceSection;
}): LanVoiceProviderBridge {
	const { controls, getConfig } = options;
	const { voice, dictation } = controls;

	return {
		provider: "grok",

		async startConversation({
			ctx,
			sink,
			signal,
			onEnded,
		}): Promise<LanConversationHandle> {
			signal.throwIfAborted();
			const muteListeners = new Set<(muted: boolean) => void>();
			let ended = false;
			let unsubscribeVoice: (() => void) | undefined;
			let lastStatus = "";
			let lastMuted = voice.state().muted;
			let lastTransferred = voice.transferredControls;
			const emitMute = (muted: boolean) => {
				if (muted === lastMuted) return;
				lastMuted = muted;
				for (const listener of muteListeners) listener(muted);
			};
			const notifyEnded = (error?: Error) => {
				if (ended) return;
				ended = true;
				unsubscribeVoice?.();
				unsubscribeVoice = undefined;
				if (lastTransferred) {
					lastTransferred = undefined;
					sink.onTransferEnded(error);
				}
				onEnded(error);
			};
			const audio = new GrokLanConversationAudio(sink, emitMute, () =>
				notifyEnded(),
			);
			unsubscribeVoice = controls.onVoiceChange(() => {
				const state = voice.state();
				if (state.status !== lastStatus) {
					lastStatus = state.status;
					sink.setStatus(state.status);
				}
				emitMute(state.muted);
				const transferred = voice.transferredControls;
				if (transferred !== lastTransferred) {
					if (lastTransferred && !transferred) sink.onTransferEnded();
					lastTransferred = transferred;
					if (transferred) sink.onTransferred(transferred);
				}
			});

			const onAbort = () => controls.cancelStartup();
			signal.addEventListener("abort", onAbort, { once: true });
			try {
				await controls.startVoice(ctx, audio);
				if (signal.aborted) {
					await controls.stopCall();
					throw new Error("Voice startup cancelled");
				}
			} catch (error) {
				unsubscribeVoice?.();
				unsubscribeVoice = undefined;
				throw error;
			} finally {
				signal.removeEventListener("abort", onAbort);
			}

			return {
				provider: "grok",
				get inputMuted() {
					return voice.state().muted;
				},
				sendAudio(pcm) {
					audio.pushAudio(pcm);
				},
				setInputMuted(muted) {
					voice.mute(muted);
				},
				setInputTooQuiet(_quiet) {},
				setInputActive(_active) {},
				onMuteChange(listener) {
					muteListeners.add(listener);
					return () => {
						muteListeners.delete(listener);
					};
				},
				async stop() {
					unsubscribeVoice?.();
					unsubscribeVoice = undefined;
					await controls.stopCall();
				},
				get transferred() {
					return voice.transferredControls;
				},
			};
		},

		async startDictation({
			ctx,
			onPartial,
			onError,
		}): Promise<LanDictationHandle> {
			const audio = new GrokLanDictationAudio();
			let lastText = "";
			let reportedError = false;
			let active = true;
			const unsubscribe = controls.onDictationChange(() => {
				if (!active) return;
				const state = dictation.state();
				if (state.text !== lastText) {
					lastText = state.text;
					onPartial?.(state.text);
				}
				if (state.error && !reportedError) {
					reportedError = true;
					onError(new Error(state.error));
				}
			});
			try {
				await controls.startDictation(ctx, audio);
			} catch (error) {
				active = false;
				unsubscribe();
				throw error;
			}
			return {
				append(pcm) {
					audio.pushAudio(pcm);
				},
				async finish() {
					try {
						const text = await controls.finishDictation();
						return text.trim() || undefined;
					} finally {
						active = false;
						unsubscribe();
					}
				},
				async cancel() {
					active = false;
					unsubscribe();
					await controls.cancelDictation();
				},
			};
		},

		validateSettingsPatch(ctx, patch) {
			const validated = normalizeGrokVoiceSection(patch, getConfig(), true);
			if (Object.hasOwn(patch, "access")) {
				validateAccess(ctx, validated.access);
			}
		},
	};
}
