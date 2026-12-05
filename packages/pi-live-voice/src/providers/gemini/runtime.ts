import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../shared/handoff-link.ts";
import { PcmHandoffManager } from "../../shared/pcm-handoff/manager.ts";
import {
	GEMINI_LIVE_MODEL,
	type VoiceProviderRuntime,
	type VoiceProviderRuntimeDeps,
} from "../../types.ts";
import { NativeAudio } from "../grok/audio/native.ts";
import { GeminiController } from "./controller.ts";
import { createGeminiLanBridge } from "./lan-bridge.ts";
import { GeminiPiOutput } from "./pi-output.ts";

export function createGeminiVoiceRuntime(
	deps: VoiceProviderRuntimeDeps,
): VoiceProviderRuntime {
	const controller = new GeminiController(deps.pi);
	const getConfig = (ctx?: ExtensionContext) => {
		const effective = deps.getEffectiveConfig(ctx ?? deps.getContext());
		return { ...effective.gemini, context: effective.context };
	};
	const handoff = new PcmHandoffManager({
		pi: deps.pi,
		voice: controller,
		getConfig: () => getConfig(),
		isBusy: () => controller.preparing,
		getFallbackContext: deps.getContext,
	});
	controller.onHandoffNotice = (message) => handoff.publishNotice(message);
	const lan = createGeminiLanBridge(controller, getConfig);
	const output = new GeminiPiOutput();
	const stopProviderStream = deps.pi.on("provider_stream_event", (event) => {
		const call = controller.call;
		if (call)
			output.providerStream(
				call.conversation,
				event,
				() => getConfig(call.ctx).context.forwardReasoningSummaries,
			);
	});
	const announcements = new Map<string, string>();

	const startLocal = async (ctx: ExtensionContext) => {
		if (controller.transferred) return controller.transferred.startCall();
		await controller.startConversation({
			ctx,
			config: getConfig(ctx),
			audio: new NativeAudio(),
		});
	};
	const startDictation = async (ctx: ExtensionContext) => {
		await controller.startDictation({
			ctx,
			audio: new NativeAudio(),
			local: true,
		});
	};
	const finishLocalDictation = async () => {
		const run = controller.dictation;
		if (run?.local) await run.finish();
	};
	const toggleDictation = async (ctx: ExtensionContext) => {
		if (controller.dictation?.local) await finishLocalDictation();
		else await startDictation(ctx);
	};
	const mute = () => controller.mute(!controller.state().muted);

	return {
		provider: "gemini",
		audioTransport: "pcm24",
		createLanBridge: () => lan,
		handleLocal: startLocal,
		handleDictate: toggleDictation,
		async handleCancel() {
			const run = controller.dictation;
			if (run) await controller.stopRun(run);
		},
		handleMute: mute,
		async handleStop() {
			await controller.stop();
		},
		async handleSetup(ctx) {
			ctx.ui.notify(
				"Gemini uses the default microphone and speaker. Save a Google AI Studio API key with /login google or set GEMINI_API_KEY on the Pi host.",
				"info",
			);
		},
		async handleShortcut(action, ctx) {
			if (action === "voice") {
				if (controller.call || controller.transferred) await controller.stop();
				else await startLocal(ctx);
			} else if (action === "dictate-toggle") await toggleDictation(ctx);
			else if (action === "dictate-start") await startDictation(ctx);
			else if (action === "dictate-finish") await finishLocalDictation();
			else mute();
		},
		handlePromptAnnouncement(report) {
			if (!report.active || !report.prompt.trim()) {
				announcements.delete(report.id);
			} else if (
				controller.call &&
				announcements.get(report.id) !== report.prompt
			) {
				announcements.set(report.id, report.prompt);
				controller.call.conversation.context(report.prompt);
			}
		},
		async handlePiEvent(eventName, event, ctx) {
			if (eventName === "session_start" || eventName === "session_shutdown") {
				handoff.reset();
				if (eventName === "session_start") handoff.setContext(ctx);
				announcements.clear();
				output.start();
				await controller.stop();
				return;
			}

			handoff.publishEvent(eventName, event);
			if (eventName === "agent_settled") handoff.notifySettled();
			const run = controller.call;
			if (!run) return;
			if (eventName === "input" && isRecord(event)) {
				if (
					event["source"] !== "extension" &&
					typeof event["text"] === "string"
				) {
					run.conversation.context(
						"Already delivered to Pi, do not delegate this:\n" + event["text"],
						false,
					);
				}
			} else if (eventName === "session_compact") {
				await run.conversation.compacted(run.abort.signal);
			} else if (eventName === "message_start") {
				output.start();
			} else if (
				(eventName === "message_update" || eventName === "message_end") &&
				isRecord(event)
			) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant") {
					const reply = message as unknown as AssistantMessage;
					if (eventName === "message_end") {
						output.end(
							run.conversation,
							reply,
							getConfig(ctx).context.forwardReasoningSummaries,
						);
					} else {
						const update = event["assistantMessageEvent"];
						if (
							isRecord(update) &&
							update["type"] === "thinking_end" &&
							typeof update["contentIndex"] === "number"
						)
							output.summary(
								run.conversation,
								reply,
								update["contentIndex"],
								getConfig(ctx).context.forwardReasoningSummaries,
							);
					}
				}
			}
		},
		handoffStatus: () => handoff.status(),
		handoffDepart: (channel) => handoff.depart(channel),
		handoffArrive: (channel, continuity) => handoff.arrive(channel, continuity),
		isBusy: () => controller.preparing || handoff.status().busy,
		isActive: () => controller.active,
		formatStatus(config) {
			const status = deps.lan.status();
			return [
				"Gemini voice: " + controller.status,
				GEMINI_LIVE_MODEL,
				config.gemini.voice,
				...(controller.state().muted ? ["mic muted"] : []),
				...(status.running ? ["LAN on (" + status.urls.join(", ") + ")"] : []),
			].join(" · ");
		},
		async dispose() {
			stopProviderStream();
			handoff.reset();
			await controller.dispose();
		},
	};
}
