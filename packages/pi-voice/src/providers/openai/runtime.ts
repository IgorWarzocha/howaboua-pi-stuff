import { dirname } from "node:path";
import type {
	AssistantMessage,
	AssistantMessageEvent,
} from "@earendil-works/pi-ai";
import {
	type ExtensionContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import type {
	RealtimeVoicePromptReport,
	VoiceConfig,
	VoiceLanServiceStatus,
	VoicePiEventName,
	VoiceProviderRuntime,
	VoiceProviderRuntimeDeps,
	VoiceRemoteAppsHost,
	VoiceShortcutAction,
} from "../../types.ts";
import { resolveVoiceHelperBinary } from "./binary.ts";
import { toOpenAIProviderConfig } from "./config-adapter.ts";
import { CodexVoiceController } from "./controller.ts";
import { admitCustomTurn } from "./custom-turn-admission.ts";
import { OpenAIVoiceHandoffController } from "./handoff.ts";
import { type BrowserReceipt, connectBrowserVoice } from "./lan/connect.ts";
import { CodexLanVoiceServerController } from "./lan/controller.ts";
import { startLanRemoteCreateTurn } from "./lan/create.ts";
import {
	isVoiceRequestId,
	type LanReceipt,
	writeLanReceipt,
} from "./lan/receipt.ts";
import { registerContextWindowPreparation } from "./pcc-bridges.ts";
import { buildVoiceSetupInstructions } from "./setup.ts";
import { type CodexVoiceMode, codexVoiceSetupMessage } from "./ui.ts";

// Never evict a connect: forgetting it would permit a second browser start.
const MAX_REQUESTS = 256;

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
	const getProviderConfig = () => toOpenAIProviderConfig(deps.readConfig());
	const voice = new CodexVoiceController(pi);
	const lanVoice = new CodexLanVoiceServerController({
		pi,
		voice,
		getConfig: getProviderConfig,
		readVoiceConfig: () => deps.readConfig(),
		writeVoiceConfig: (config) => deps.writeConfig(config),
		configPath: deps.getConfigPath(),
		sendUserMessage: (text, ctx) =>
			pi.sendUserMessage(
				text,
				ctx.isIdle() ? undefined : { deliverAs: "steer" },
			),
		agentDir: dirname(deps.getConfigPath()),
		remoteApps: deps.remoteApps,
	});
	const handoff = new OpenAIVoiceHandoffController({
		pi,
		voice,
		lanVoice,
		getConfig: getProviderConfig,
		getContext: () => deps.getContext(),
	});
	const requests = new Map<string, Promise<LanReceipt>>();
	const unregisterWindowPrep = registerContextWindowPreparation(
		pi,
		async (ctx) => {
			voice.announceContextTransition("rollover");
			await voice.refreshRealtimeContext(ctx, getProviderConfig(), {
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
		const config = getProviderConfig();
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
			mode === "dictation" ? "/voice dictate" : "/voice local";
		if (await requestSetup(ctx, retryCommand, false, mode)) return;
		await voice.start(ctx, getProviderConfig(), mode);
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

	const toggleServer = async (ctx: ExtensionContext): Promise<void> => {
		const enabled = !lanVoice.status().running;
		await lanVoice.setEnabled(enabled, ctx);
		if (!enabled) ctx.ui.notify("Voice control server stopped", "info");
	};

	const runServerAction = async (
		ctx: ExtensionContext,
		action: "ensure" | "status" | "connect",
		options: {
			requestId?: string | undefined;
			browserRoute?: string | undefined;
			explicitUrl?: string | undefined;
		},
	): Promise<void> => {
		const { requestId, browserRoute, explicitUrl } = options;
		if (requestId && !isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /voice server ensure|status [UUID-v4] or server connect <browser-route> <UUID-v4> [listener-url]",
				"warning",
			);
			return;
		}
		const key = action === "connect" ? requestId?.toLowerCase() : undefined;
		const previous = key ? requests.get(key) : undefined;
		const execute = async (): Promise<LanReceipt> => {
			let failure: string | undefined;
			let browser: BrowserReceipt = browserRoute
				? { browserRoute, browserStatus: "error" }
				: {};
			let server;
			try {
				if (key && requests.size >= MAX_REQUESTS)
					throw new Error(
						"Voice request limit reached for this Pi session. Start a new session before submitting another request",
					);
				if (action !== "status" && ctx.mode !== "tui")
					throw new Error("Voice requires interactive TUI mode");
				if (action === "connect" && browserRoute) {
					browser = await lanVoice.connectBrowser(ctx, (state, signal) =>
						connectBrowserVoice(browserRoute, state.urls, explicitUrl, signal),
					);
					if (browser.browserStatus !== "listening")
						failure =
							browser.browserError ?? "Browser voice did not reach listening";
				}
				server =
					action === "ensure"
						? await lanVoice.setEnabled(true, ctx)
						: await lanVoice.getStatus();
			} catch (error) {
				failure = error instanceof Error ? error.message : String(error);
				if (browserRoute)
					browser = {
						...browser,
						browserStatus: "error",
						browserError: failure,
					};
				server = await lanVoice.getStatus();
			}
			return {
				version: 1,
				requestId: requestId ?? "",
				action,
				sessionId: ctx.sessionManager.getSessionId(),
				terminalId: process.env["HC_TERMINAL_ID"] ?? null,
				provider: "openai",
				status:
					failure !== undefined
						? "error"
						: server.running
							? "running"
							: "stopped",
				...server,
				...browser,
				...(failure !== undefined ? { error: failure } : {}),
			};
		};
		const pending = previous ?? execute();
		if (key && !previous && requests.size < MAX_REQUESTS)
			requests.set(key, pending);
		const receipt = { ...(await pending), requestId: requestId ?? "" };
		if (requestId) {
			try {
				await writeLanReceipt(getAgentDir(), receipt);
			} catch (error) {
				ctx.ui.notify(
					`Voice receipt could not be written: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		} else {
			ctx.ui.notify(
				receipt.error ??
					(receipt.running
						? `Voice control server is running:\n${receipt.urls.join("\n")}`
						: "Voice control server is stopped"),
				receipt.error !== undefined ? "error" : "info",
			);
		}
	};

	const sanitizeTurnEnd = (event: unknown): unknown => {
		const record = asRecord(event);
		// Boundary previews contain the whole context, not browser notification data.
		return {
			type: record["type"],
			turnIndex: record["turnIndex"],
			message: record["message"],
			toolResults: record["toolResults"],
			messageEntryId: record["messageEntryId"],
			toolResultEntryIds: record["toolResultEntryIds"],
			outcome: record["outcome"],
		};
	};

	return {
		provider: "openai",
		audioTransport: "webrtc",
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
			if (lanVoice.status().running) {
				await lanVoice.setEnabled(false, ctx);
				ctx.ui.notify("Voice control server stopped", "info");
			}
		},
		async handleSetup(ctx) {
			await requestSetup(ctx, "/voice local", true);
		},
		async handleCreate(ctx) {
			try {
				const status = await lanVoice.setEnabled(true, ctx);
				const baseUrl = status.urls[0];
				if (!baseUrl) throw new Error("Control server has no reachable URL");
				startLanRemoteCreateTurn(pi, {
					appDirectory: ctx.cwd,
					configPath: deps.getConfigPath(),
					discoveryUrl: `${baseUrl}/api/discovery`,
				});
			} catch (error) {
				ctx.ui.notify(
					`Could not create a custom web app: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		},
		async handleServer(ctx) {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("Voice requires interactive TUI mode", "error");
				return;
			}
			try {
				await toggleServer(ctx);
			} catch (error) {
				ctx.ui.notify(
					`Could not toggle voice control server: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		},
		handleServerEnsure(ctx, args) {
			return runServerAction(ctx, "ensure", { requestId: args.requestId });
		},
		handleServerStatus(ctx, args) {
			return runServerAction(ctx, "status", { requestId: args.requestId });
		},
		handleServerConnect(ctx, args) {
			return runServerAction(ctx, "connect", {
				browserRoute: args.browserRoute,
				requestId: args.requestId,
				explicitUrl: args.explicitUrl,
			});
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
				case "server":
					await toggleServer(ctx);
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
					requests.clear();
					handoff.reset();
					await lanVoice.stop(ctx);
					voice.resetContextAnnouncements();
					voice.resetSessionContext();
					return;
				case "session_tree":
					voice.resetVoiceBranch(ctx);
					return;
				case "session_shutdown": {
					requests.clear();
					handoff.reset();
					const failures: unknown[] = [];
					try {
						await lanVoice.stop(ctx);
					} catch (error) {
						failures.push(error);
					}
					try {
						await voice.stop({ announce: true });
					} catch (error) {
						failures.push(error);
					}
					if (failures.length === 1) throw failures[0];
					if (failures.length > 1)
						throw new AggregateError(failures, "OpenAI voice shutdown failed");
					return;
				}
				case "session_before_compact": {
					const reason = record["reason"];
					if (reason === "threshold" || reason === "overflow")
						voice.announceContextTransition(reason);
					return;
				}
				case "session_compact":
					voice.resetContextAnnouncements();
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					await voice.refreshRealtimeContext(ctx, getProviderConfig());
					return;
				case "message_start": {
					const message = record["message"] as { role?: string } | undefined;
					if (message?.role === "user" || message?.role === "custom")
						voice.piUserMessage(message);
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "message_update": {
					const update = record["assistantMessageEvent"] as
						| AssistantMessageEvent
						| undefined;
					if (update) voice.streamUpdate(update);
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "message_end": {
					const message = record["message"] as AssistantMessage | undefined;
					if (message?.role === "assistant") {
						voice.finishAgentMessage(
							message,
							getProviderConfig().voice.forwardReasoningSummaries,
						);
						lanVoice.assistantMessage(message);
					}
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "input": {
					if (record["source"] !== "extension")
						voice.piInput(
							record["text"],
							record["streamingBehavior"] as "steer" | "followUp" | undefined,
						);
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				}
				case "agent_start":
					voice.agentStarted();
					lanVoice.agentStarted();
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				case "agent_settled":
					voice.settleTurn();
					lanVoice.agentSettled();
					handoff.notifyAgentSettled();
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				case "ui_prompt_start":
					lanVoice.uiPromptStarted(
						typeof record["title"] === "string" ? record["title"] : undefined,
					);
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				case "ui_prompt_end":
					lanVoice.uiPromptEnded(!ctx.isIdle());
					lanVoice.piEvent(eventName, event);
					handoff.publishEvent(eventName, event);
					return;
				case "turn_end": {
					const sanitized = sanitizeTurnEnd(event);
					lanVoice.piEvent(eventName, sanitized);
					handoff.publishEvent(eventName, sanitized);
					return;
				}
				default:
					lanVoice.piEvent(eventName, event);
					if (HANDOFF_EVENTS.has(eventName))
						handoff.publishEvent(eventName, event);
					return;
			}
		},
		async ensureLanService(ctx): Promise<VoiceLanServiceStatus> {
			const status = await lanVoice.setEnabled(true, ctx);
			return { running: status.running, urls: status.urls };
		},
		getLanStatus(): VoiceLanServiceStatus {
			const status = lanVoice.status();
			return { running: status.running, urls: status.urls };
		},
		async setLanEnabled(enabled, ctx): Promise<VoiceLanServiceStatus> {
			const status = await lanVoice.setEnabled(enabled, ctx);
			return { running: status.running, urls: status.urls };
		},
		attachRemoteApp(apps: VoiceRemoteAppsHost) {
			lanVoice.setRemoteApps(apps);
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
			return voice.active || lanVoice.status().running || handoff.status().busy;
		},
		isActive() {
			return voice.active || lanVoice.status().running;
		},
		formatStatus(config: VoiceConfig) {
			const server = lanVoice.status();
			return `Voice (OpenAI): model ${config.openai.model}, voice ${config.openai.v3Voice}, dictation ${config.shortcuts.dictationMode}, server ${server.running ? server.urls.join(", ") : "off"}`;
		},
		async dispose() {
			unregisterWindowPrep();
			requests.clear();
			handoff.reset();
			const ctx = deps.getContext();
			const failures: unknown[] = [];
			try {
				await lanVoice.stop(ctx);
			} catch (error) {
				failures.push(error);
			}
			try {
				await voice.stop({ announce: true });
			} catch (error) {
				failures.push(error);
			}
			voice.dispose();
			if (failures.length === 1) throw failures[0];
			if (failures.length > 1)
				throw new AggregateError(failures, "OpenAI voice dispose failed");
		},
	};
}
