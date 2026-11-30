import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type {
	LanConversationHandle,
	LanDictationHandle,
	LanVoiceProviderBridge,
} from "../../lan/bridge.ts";
import type { TransferredVoiceControls } from "../../types.ts";
import { resolveCodexVoiceAuth } from "./auth.ts";
import { CANCELLED, interruptible } from "./cancellation.ts";
import type { OpenAIProviderConfig } from "./config-adapter.ts";
import type {
	PreparedRealtimeContext,
	RealtimePeerPlan,
} from "./controller/start.ts";
import type { CodexVoiceController } from "./controller.ts";
import type { RealtimeConversation } from "./conversation/session.ts";
import { CodexDictationTranscriber } from "./dictation/transcriber.ts";
import { LanHostRealtimePeer } from "./lan-peer.ts";
import { hasRealtimeWebSearch } from "./realtime-web-search.ts";

interface OpenAILanTakeoverArrival {
	prepared: PreparedRealtimeContext;
	inputMuted: boolean;
	alternateVoice: boolean;
}

function parseArrival(value: unknown): OpenAILanTakeoverArrival | undefined {
	if (!value || typeof value !== "object") return undefined;
	const record = value as Record<string, unknown>;
	if (
		!record["prepared"] ||
		typeof record["prepared"] !== "object" ||
		typeof record["inputMuted"] !== "boolean" ||
		typeof record["alternateVoice"] !== "boolean"
	) {
		return undefined;
	}
	return {
		prepared: record["prepared"] as PreparedRealtimeContext,
		inputMuted: record["inputMuted"],
		alternateVoice: record["alternateVoice"],
	};
}

export function createOpenAILanBridge(options: {
	pi: ExtensionAPI;
	voice: CodexVoiceController;
	getConfig(ctx?: ExtensionContext): OpenAIProviderConfig;
}): LanVoiceProviderBridge {
	const { pi, voice, getConfig } = options;

	return {
		provider: "openai",
		hasWebSearch: () => hasRealtimeWebSearch(pi),

		async startConversation({
			ctx,
			sink,
			signal,
			arrival,
			onEnded,
		}): Promise<LanConversationHandle> {
			const arrivalPayload = parseArrival(arrival);
			let activePeer: LanHostRealtimePeer | undefined;
			let activeSession: RealtimeConversation | undefined;
			let transferredControls: TransferredVoiceControls | undefined;
			let activated = false;
			let closed = false;

			const plan: RealtimePeerPlan = {
				onStatus: (status) => {
					if (!transferredControls) sink.setStatus(status);
				},
				createPeer: () => {
					let peer!: LanHostRealtimePeer;
					peer = new LanHostRealtimePeer({
						drainPlayback: (drainSignal, seal) => {
							if (activePeer !== peer) {
								return Promise.reject(
									new Error("Voice playback owner changed"),
								);
							}
							return sink.drain(drainSignal, seal);
						},
						onAudio: (pcm) => {
							if (activePeer === peer) sink.play(pcm);
						},
						onSpeakerSuppressed: (suppressed) => {
							if (activePeer === peer) sink.setSpeakerSuppressed(suppressed);
						},
					});
					return peer;
				},
				onStopped: () => {
					if (transferredControls || closed) return;
					closed = true;
					activePeer = undefined;
					activeSession = undefined;
					onEnded();
				},
				onTransferred: (peer, controls) => {
					transferredControls = controls;
					activePeer = peer as LanHostRealtimePeer;
					activeSession = undefined;
					sink.onTransferred(controls);
					sink.setSpeakerSuppressed(activePeer.isSpeakerSuppressed);
				},
				onTransferEnded: (peer, error) => {
					if (!transferredControls || (activePeer && activePeer !== peer)) {
						return;
					}
					activePeer = undefined;
					activeSession = undefined;
					closed = true;
					sink.onTransferEnded(error);
				},
				onActive: (conversation, peer) => {
					activated = true;
					activePeer = peer as LanHostRealtimePeer;
					activeSession = conversation;
					sink.setSpeakerSuppressed(activePeer.isSpeakerSuppressed);
				},
				onInactive: (conversation, error, resuming) => {
					if (transferredControls) return;
					if (activeSession === conversation) {
						activePeer = undefined;
						activeSession = undefined;
					}
					if (resuming) return;
					if (activated && !closed) {
						closed = true;
						onEnded(error);
					}
				},
			};

			const started = await voice.startRealtimeWithPeerPlan(
				ctx,
				getConfig(ctx),
				plan,
				signal,
				arrivalPayload?.prepared,
				arrivalPayload?.inputMuted,
				arrivalPayload?.alternateVoice,
			);
			if (!started) throw new Error("Codex voice could not start");

			return {
				provider: "openai",
				get inputMuted() {
					return transferredControls?.inputMuted ?? voice.inputMuted;
				},
				get transferred() {
					return transferredControls;
				},
				sendAudio(pcm) {
					activePeer?.sendAudio(pcm);
				},
				setInputMuted(muted) {
					if (transferredControls) {
						transferredControls.setInputMuted(muted);
						return;
					}
					if (!voice.setInputMuted(muted)) {
						throw new Error("Realtime voice is not active");
					}
				},
				setInputTooQuiet(quiet) {
					if (!transferredControls) voice.setInputTooQuiet(quiet);
				},
				setInputActive(active) {
					if (activeSession) {
						voice.setConversationInputActive(activeSession, active);
					}
				},
				onDiagnostics(diagnostics) {
					voice.lanPlaybackDiagnostics(diagnostics);
				},
				onMuteChange(listener) {
					return voice.onInputMuteChange(listener);
				},
				async stop() {
					closed = true;
					activePeer = undefined;
					activeSession = undefined;
					await voice.stopRealtimeWithPeerPlan(plan, { announce: true });
				},
			};
		},

		async startDictation({ ctx, onError }): Promise<LanDictationHandle> {
			const startAbort = new AbortController();
			let finishedOrCancelled = false;
			const transcriber = new CodexDictationTranscriber({
				onError: (error) => {
					if (!finishedOrCancelled) onError(error);
				},
				onStatus: () => {},
			});
			try {
				const auth = await interruptible(
					resolveCodexVoiceAuth(ctx),
					startAbort.signal,
				);
				if (auth === CANCELLED) {
					throw new Error("Codex dictation start was cancelled");
				}
				await transcriber.start(auth);
				voice.announceDictation(ctx);
			} catch (error) {
				finishedOrCancelled = true;
				await transcriber.close();
				throw error;
			}
			return {
				append(pcm) {
					if (!finishedOrCancelled) transcriber.append(pcm);
				},
				async finish() {
					if (finishedOrCancelled) return undefined;
					finishedOrCancelled = true;
					return transcriber.finish();
				},
				async cancel() {
					finishedOrCancelled = true;
					startAbort.abort();
					await transcriber.close();
				},
			};
		},
	};
}
