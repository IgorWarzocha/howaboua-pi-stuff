import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../shared/handoff-link.ts";
import type {
	RealtimeVoicePromptReport,
	VoiceConfig,
	VoiceHandoffChannel,
	VoicePiEventName,
	VoiceProviderRuntime,
	VoiceProviderRuntimeDeps,
	VoiceShortcutAction,
} from "../../types.ts";
import { GrokControls } from "./controls.ts";
import { PcmHandoffManager } from "../../shared/pcm-handoff/manager.ts";
import { createGrokLanBridge } from "./lan-bridge.ts";

export function createGrokVoiceRuntime(
	deps: VoiceProviderRuntimeDeps,
): VoiceProviderRuntime {
	const { pi } = deps;
	const getGrokConfig = (ctx?: ExtensionContext) => {
		const effective = deps.getEffectiveConfig(ctx ?? deps.getContext());
		return { ...effective.grok, context: effective.context };
	};
	const controls = new GrokControls(pi, () => getGrokConfig());
	const { voice, dictation } = controls;

	const isDictationBusy = () =>
		["connecting", "recording", "finishing"].includes(dictation.state().status);

	const handoff = new PcmHandoffManager({
		pi,
		voice,
		getConfig: () => getGrokConfig(),
		isBusy: () => controls.preparing || isDictationBusy(),
		getFallbackContext: () => deps.getContext(),
	});

	const activeAnnouncements = new Map<string, string>();
	const lanBridge = createGrokLanBridge({
		controls,
		getConfig: () => getGrokConfig(),
	});

	const isActive = () => voice.state().status !== "idle" || isDictationBusy();

	return {
		provider: "grok",
		audioTransport: "pcm24",
		createLanBridge() {
			return lanBridge;
		},
		async handleLocal(ctx) {
			await controls.startVoice(ctx);
		},
		async handleDictate(ctx) {
			await controls.toggleDictation(ctx);
		},
		async handleCancel() {
			await controls.cancelDictation();
		},
		handleMute() {
			voice.mute(!voice.state().muted);
		},
		async handleStop(ctx) {
			const hadActivity = isActive() || controls.preparing;
			await controls.stop();
			if (!hadActivity) ctx.ui.notify("Voice is already stopped.", "info");
		},
		async handleSetup(ctx) {
			ctx.ui.notify(
				"Grok voice uses the bundled local audio helper automatically. Choose microphone and speaker in /live-voice → Voice → Audio devices.",
				"info",
			);
		},
		async handleShortcut(action: VoiceShortcutAction, ctx: ExtensionContext) {
			if (action === "voice") await controls.toggleVoice(ctx);
			else if (action === "dictate-toggle") await controls.toggleDictation(ctx);
			else if (action === "dictate-start") await controls.startDictation(ctx);
			else if (action === "dictate-finish") await controls.finishDictation();
			else if (action === "mute") voice.mute(!voice.state().muted);
		},
		handlePromptAnnouncement(report: RealtimeVoicePromptReport) {
			if (!report.active || !report.prompt.trim()) {
				activeAnnouncements.delete(report.id);
				return;
			}
			if (activeAnnouncements.get(report.id) === report.prompt) return;
			activeAnnouncements.set(report.id, report.prompt);
			voice.announce(report.prompt);
		},
		async handlePiEvent(
			eventName: VoicePiEventName,
			event: unknown,
			ctx: ExtensionContext,
		) {
			if (eventName === "session_start") {
				handoff.reset();
				handoff.setContext(ctx);
				activeAnnouncements.clear();
				await controls.stop();
				return;
			}
			if (eventName === "session_shutdown") {
				handoff.reset();
				activeAnnouncements.clear();
				await controls.stop();
				return;
			}
			if (eventName === "input" && isRecord(event)) {
				if (
					event["source"] !== "extension" &&
					typeof event["text"] === "string"
				)
					voice.input(event["text"]);
			} else if (eventName === "agent_start") {
				voice.working();
			} else if (eventName === "message_start" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant")
					voice.messageStarted();
			} else if (eventName === "message_update" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant") {
					voice.stream(message as unknown as AssistantMessage);
				}
			} else if (eventName === "message_end" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant") {
					voice.message(
						message as unknown as AssistantMessage,
						getGrokConfig(ctx).context.forwardReasoningSummaries,
					);
				}
			} else if (eventName === "agent_settled") {
				voice.settled();
				handoff.notifySettled();
			} else if (eventName === "session_compact") {
				await voice.compacted(ctx);
			}
			handoff.publishEvent(eventName, event);
		},
		handoffStatus() {
			return handoff.status();
		},
		handoffDepart(channel: VoiceHandoffChannel) {
			return handoff.depart(channel);
		},
		handoffArrive(channel: VoiceHandoffChannel, continuity: string) {
			return handoff.arrive(channel, continuity);
		},
		isBusy() {
			return controls.preparing || isDictationBusy() || handoff.status().busy;
		},
		isActive,
		formatStatus(config: VoiceConfig) {
			const call = voice.state();
			const lan = deps.lan.status();
			const parts = [
				`Grok voice: ${call.status}`,
				`model ${config.grok.model}`,
				`voice ${config.grok.voice}`,
				...(call.muted ? ["mic muted"] : []),
				...(lan.running ? [`LAN on (${lan.urls.join(", ")})`] : []),
			];
			return parts.join(" · ");
		},
		async dispose() {
			handoff.reset();
			activeAnnouncements.clear();
			await controls.dispose();
		},
	};
}
