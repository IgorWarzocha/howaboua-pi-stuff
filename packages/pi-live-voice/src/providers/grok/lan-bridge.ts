import { normalizeGrokVoiceSection } from "../../config/schema.ts";
import type {
	LanConversationHandle,
	LanDictationHandle,
	LanVoiceProviderBridge,
} from "../../lan/bridge.ts";
import type { GrokVoiceSection } from "../../types.ts";
import { LanPcmAudio } from "../../lan/pcm-audio.ts";
import type { GrokControls } from "./controls.ts";
import { validateAccess } from "./credentials.ts";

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
			const audio = new LanPcmAudio({
				sink,
				onMute: emitMute,
				onClose: () => {
					if (!lastTransferred) notifyEnded();
				},
			});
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
				if (lastTransferred && voice.transferredError)
					notifyEnded(voice.transferredError);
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
				onDiagnostics(diagnostics) {
					voice.lanPlaybackDiagnostics(audio, diagnostics);
				},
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
			const audio = new LanPcmAudio();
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
