import type {
	AssistantMessage,
	AssistantMessageEvent,
} from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { registerContextWindowPreparation } from "../../shared/pcc-bridges.ts";
import type {
	RealtimeVoicePromptReport,
	VoiceConfig,
	VoicePiEventName,
	VoiceProviderRuntime,
	VoiceProviderRuntimeDeps,
	VoiceShortcutAction,
} from "../../types.ts";
import { resolveVoiceHelperBinary } from "./binary.ts";
import { toOpenAIProviderConfig } from "./config-adapter.ts";
import { CodexVoiceController } from "./controller.ts";
import { admitCustomTurn } from "./custom-turn-admission.ts";
import { OpenAIVoiceHandoffController } from "./handoff.ts";
import { createOpenAILanBridge } from "./lan-bridge.ts";
import { buildVoiceSetupInstructions } from "./setup.ts";
import { type CodexVoiceMode, codexVoiceSetupMessage } from "./ui.ts";

const HANDOFF_EVENTS = new Set<VoicePiEventName>([
	"session_info_changed",
	"message_start",
	"message_update",
	"message_end",
	"input",
	"agent_start",
	"agent_settled",
	"agent_end",
	"ui_prompt_start",
	"ui_prompt_end",
	"tool_execution_start",
	"tool_execution_update",
	"tool_execution_end",
	"session_compact",
	"turn_start",
	"turn_end",
]);

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)
		: {};
}

export function createOpenAIVoiceRuntime(
	deps: VoiceProviderRuntimeDeps,
): VoiceProviderRuntime {
	const { pi } = deps;
	const getProviderConfig = (ctx?: ExtensionContext) =>
		toOpenAIProviderConfig(deps.getEffectiveConfig(ctx));
	const voice = new CodexVoiceController(pi);
	const handoff = new OpenAIVoiceHandoffController({
		pi,
		voice,
		lanVoice: deps.lan,
		getConfig: () => getProviderConfig(),
		getContext: () => deps.getContext(),
	});
	const lanBridge = createOpenAILanBridge({
		pi,
		voice,
		getConfig: getProviderConfig,
	});
	const unregisterWindowPrep = registerContextWindowPreparation(
		pi,
		async (ctx) => {
			voice.announceContextTransition("rollover");
			await voice.refreshRealtimeContext(ctx, getProviderConfig(ctx), {
				sourceLeafId: ctx.sessionManager.getLeafId() ?? undefined,
			});
		},
	);

	const requestSetup = async (
		ctx: ExtensionContext,
		retryCommand: string,
		force: boolean,
		mode?: CodexVoiceMode,
	): Promise<boolean> => {
		const config = getProviderConfig(ctx);
		if (!force && config.voice.audioSetupCompleted) return false;
		if (mode === "realtime" && voice.prepareRealtimePrompt(ctx) === undefined)
			return true;
		if (!ctx.isIdle()) {
			ctx.ui.notify(
				"Wait for the current turn before setting up OpenAI voice.",
				"info",
			);
			return true;
		}
		const admission = admitCustomTurn(pi, ctx);
		if (admission) await admission;
		pi.sendMessage(
			codexVoiceSetupMessage(
				buildVoiceSetupInstructions({
					config,
					configPath: deps.getConfigPath(),
					helperPath: resolveVoiceHelperBinary(
						config.tools.customRustBinariesDir,
					),
					retryCommand,
				}),
			),
			{ triggerTurn: true },
		);
		return true;
	};

	const startMode = async (
		mode: CodexVoiceMode,
		ctx: ExtensionContext,
	): Promise<void> => {
		if (voice.activeMode === mode) return;
		const retryCommand =
			mode === "dictation" ? "/live-voice dictate" : "/live-voice local";
		if (await requestSetup(ctx, retryCommand, false, mode)) return;
		await voice.start(ctx, getProviderConfig(ctx), mode);
	};

	const stopVoice = async (): Promise<void> => {
		if (voice.activeMode === "dictation")
			await voice.finishDictation({ announce: true });
		else await voice.stop({ announce: true });
	};

	const toggleMode = async (
		mode: CodexVoiceMode,
		ctx: ExtensionContext,
	): Promise<void> => {
		if (voice.activeMode === mode) await stopVoice();
		else await startMode(mode, ctx);
	};

	const toggleMute = (ctx: ExtensionContext): void => {
		const muted = !voice.inputMuted;
		if (!voice.setInputMuted(muted)) {
			ctx.ui.notify(
				"Start realtime voice before muting the microphone",
				"info",
			);
			return;
		}
		ctx.ui.notify(`Realtime microphone ${muted ? "muted" : "unmuted"}`, "info");
	};

	return {
		provider: "openai",
		audioTransport: "webrtc",
		createLanBridge() {
			return lanBridge;
		},
		async handleLocal(ctx) {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("Voice requires interactive TUI mode", "error");
				return;
			}
			await startMode("realtime", ctx);
		},
		async handleDictate(ctx) {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("Voice requires interactive TUI mode", "error");
				return;
			}
			await toggleMode("dictation", ctx);
		},
		async handleCancel(ctx) {
			if (voice.activeMode === "dictation") {
				await voice.stop({ announce: true });
				ctx.ui.notify("Dictation cancelled", "info");
				return;
			}
			ctx.ui.notify("No dictation is active", "info");
		},
		handleMute(ctx) {
			toggleMute(ctx);
		},
		async handleStop(ctx) {
			if (voice.active) {
				await stopVoice();
				return;
			}
			ctx.ui.notify("Voice is already stopped.", "info");
		},
		async handleSetup(ctx) {
			await requestSetup(ctx, "/live-voice local", true);
		},
		async handleShortcut(action: VoiceShortcutAction, ctx: ExtensionContext) {
			switch (action) {
				case "voice":
					await toggleMode("realtime", ctx);
					return;
				case "dictate-toggle":
					await toggleMode("dictation", ctx);
					return;
				case "dictate-start":
					await startMode("dictation", ctx);
					return;
				case "dictate-finish":
					await stopVoice();
					return;
				case "mute":
					toggleMute(ctx);
					return;
			}
		},
		handlePromptAnnouncement(report: RealtimeVoicePromptReport) {
			voice.setPrompt(report);
		},
		async handlePiEvent(eventName, event, ctx) {
			const record = asRecord(event);
			switch (eventName) {
				case "session_start":
					handoff.reset();
					voice.resetContextAnnouncements();
					voice.resetSessionContext();
					return;
				case "session_tree":
					voice.resetVoiceBranch(ctx);
					return;
				case "session_shutdown":
					handoff.reset();
					await voice.stop({ announce: true });
					return;
				case "session_before_compact": {
					const reason = record["reason"];
					if (reason === "threshold" || reason === "overflow")
						voice.announceContextTransition(reason);
					return;
				}
				case "session_compact":
					voice.resetContextAnnouncements();
					handoff.publishEvent(eventName, event);
					await voice.refreshRealtimeContext(ctx, getProviderConfig(ctx));
					return;
				case "message_start": {
					const message = record["message"] as { role?: string } | undefined;
					if (message?.role === "user" || message?.role === "custom")
						voice.piUserMessage(message);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "message_update": {
					const update = record["assistantMessageEvent"] as
						| AssistantMessageEvent
						| undefined;
					if (update) voice.streamUpdate(update);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "message_end": {
					const message = record["message"] as AssistantMessage | undefined;
					if (message?.role === "assistant") {
						voice.finishAgentMessage(
							message,
							getProviderConfig(ctx).voice.forwardReasoningSummaries,
						);
					}
					handoff.publishEvent(eventName, event);
					return;
				}
				case "input": {
					if (record["source"] !== "extension")
						voice.piInput(
							record["text"],
							record["streamingBehavior"] as "steer" | "followUp" | undefined,
						);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "agent_start":
					voice.agentStarted();
					handoff.publishEvent(eventName, event);
					return;
				case "agent_settled":
					voice.settleTurn();
					handoff.notifyAgentSettled();
					handoff.publishEvent(eventName, event);
					return;
				default:
					if (HANDOFF_EVENTS.has(eventName))
						handoff.publishEvent(eventName, event);
					return;
			}
		},
		handoffStatus() {
			return handoff.status();
		},
		handoffDepart(channel) {
			return handoff.depart(channel);
		},
		handoffArrive(channel, continuity) {
			return handoff.arrive(channel, continuity);
		},
		isBusy() {
			return voice.active || handoff.status().busy;
		},
		isActive() {
			return voice.active;
		},
		formatStatus(config: VoiceConfig) {
			const server = deps.lan.status();
			return `Voice (OpenAI): model ${config.openai.model}, voice ${config.openai.v3Voice}, dictation ${config.shortcuts.dictationMode}, server ${server.running ? server.urls.join(", ") : "off"}`;
		},
		async dispose() {
			unregisterWindowPrep();
			handoff.reset();
			try {
				await voice.stop({ announce: true });
			} finally {
				voice.dispose();
			}
		},
	};
}
