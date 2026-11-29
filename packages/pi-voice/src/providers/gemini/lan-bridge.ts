import type { LanVoiceProviderBridge } from "../../lan/bridge.ts";
import { LanPcmAudio } from "../../lan/pcm-audio.ts";
import type { GeminiVoiceSection } from "../../types.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { GeminiController } from "./controller.ts";

export function createGeminiLanBridge(
	controller: GeminiController,
	getConfig: (ctx: ExtensionContext) => GeminiVoiceSection,
): LanVoiceProviderBridge {
	return {
		provider: "gemini",
		async startConversation({
			ctx,
			sink,
			signal,
			takeoverToken,
			arrival,
			onEnded,
		}) {
			if (takeoverToken !== undefined || arrival !== undefined)
				throw new Error(
					"Gemini voice does not support replacing the LAN listener during transfer",
				);
			const audio = new LanPcmAudio({ sink });
			const muteListeners = new Set<(muted: boolean) => void>();
			const run = await controller.startConversation({
				ctx,
				audio,
				signal,
				config: getConfig(ctx),
				onStatus: (status) => sink.setStatus(status),
				onNotice: (message) =>
					sink.broadcastControl({ type: "voice.notice", message }),
				onMuted: (muted) => {
					for (const listener of muteListeners) listener(muted);
				},
				onTransferred: (controls) => sink.onTransferred(controls),
				onTransferEnded: (error) => sink.onTransferEnded(error),
				onEnded: (error) => {
					muteListeners.clear();
					onEnded(error);
				},
			});
			return {
				provider: "gemini",
				get inputMuted() {
					return run.muted;
				},
				sendAudio: (pcm) => audio.pushAudio(pcm),
				setInputMuted: (muted) => controller.muteCall(run, muted),
				setInputTooQuiet() {},
				setInputActive() {},
				onMuteChange(listener) {
					muteListeners.add(listener);
					return () => {
						muteListeners.delete(listener);
					};
				},
				stop: () => controller.stopRun(run),
			};
		},
		async startDictation({ ctx, onPartial, onError }) {
			const audio = new LanPcmAudio();
			const run = await controller.startDictation({
				ctx,
				audio,
				local: false,
				onError,
				...(onPartial ? { onPartial } : {}),
			});
			return {
				append: (pcm) => audio.pushAudio(pcm),
				finish: async () =>
					(await controller.finishDictation(run)).trim() || undefined,
				cancel: () => controller.stopRun(run),
			};
		},
	};
}
