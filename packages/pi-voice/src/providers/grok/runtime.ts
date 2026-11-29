import type { AssistantMessage } from "@earendil-works/pi-ai";
import {
	type ExtensionContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { normalizeGrokVoiceSection } from "../../config/schema.ts";
import type {
	RealtimeVoicePromptReport,
	VoiceConfig,
	VoiceHandoffChannel,
	VoicePiEventName,
	VoiceProviderRuntime,
	VoiceProviderRuntimeDeps,
	VoiceShortcutAction,
} from "../../types.ts";
import { PiActivity } from "./activity.ts";
import { GrokControls } from "./controls.ts";
import { validateAccess } from "./credentials.ts";
import { GrokHandoffManager } from "./handoff.ts";
import { isRecord } from "./handoff-wire.ts";
import { type BrowserReceipt, connectBrowserVoice } from "./lan/connect.ts";
import {
	isVoiceRequestId,
	type LanReceipt,
	writeLanReceipt,
} from "./lan/receipt.ts";
import type { startLan } from "./lan/server.ts";
import { grokSettingsSnapshot } from "./settings-snapshot.ts";

const MAX_CONNECT_REQUESTS = 256;

export function createGrokVoiceRuntime(
	deps: VoiceProviderRuntimeDeps,
): VoiceProviderRuntime {
	const { pi } = deps;
	const getGrokConfig = () => deps.readConfig().grok;
	const controls = new GrokControls(pi, getGrokConfig);
	const { voice, dictation } = controls;
	const activity = new PiActivity();

	let transferredActivity: ReturnType<PiActivity["snapshot"]> = {
		status: "idle",
		text: "",
	};
	const transferredPrompts: string[] = [];
	voice.onTransferredEvent = (event, data) => {
		if (event === "handoff_started") {
			transferredPrompts.length = 0;
			transferredActivity = { status: "idle", text: "" };
		} else if (event === "agent_start")
			transferredActivity = { status: "working", text: "" };
		else if (event === "agent_settled")
			transferredActivity = {
				...transferredActivity,
				status: transferredActivity.text ? "settled" : "idle",
			};
		else if (event === "ui_prompt_start") {
			transferredPrompts.push(
				isRecord(data) && typeof data["title"] === "string"
					? data["title"]
					: "Pi is waiting for your input in the terminal",
			);
		} else if (event === "ui_prompt_end") transferredPrompts.pop();
		else if (
			(event === "message_update" || event === "message_end") &&
			isRecord(data)
		) {
			const message = data["message"];
			if (
				isRecord(message) &&
				message["role"] === "assistant" &&
				Array.isArray(message["content"])
			) {
				const text = message["content"]
					.flatMap((part: unknown) =>
						isRecord(part) &&
						part["type"] === "text" &&
						typeof part["text"] === "string"
							? [part["text"]]
							: [],
					)
					.join("\n");
				if (text.trim()) transferredActivity = { ...transferredActivity, text };
			}
		}
	};

	const getActivity = (): ReturnType<PiActivity["snapshot"]> =>
		voice.state().status === "transferred"
			? {
					...transferredActivity,
					...(transferredPrompts.length
						? {
								status: "waiting" as const,
								prompt:
									transferredPrompts.at(-1) ??
									"Pi is waiting for your input in the terminal",
							}
						: {}),
				}
			: activity.snapshot();

	const isDictationBusy = () =>
		["connecting", "recording", "finishing"].includes(dictation.state().status);

	const handoff = new GrokHandoffManager({
		pi,
		voice,
		getConfig: getGrokConfig,
		isBusy: () => controls.preparing || isDictationBusy(),
		getFallbackContext: () => deps.getContext(),
	});

	let lan: Awaited<ReturnType<typeof startLan>> | undefined;
	let lanOperation = Promise.resolve();
	let pendingLanStarts = 0;
	let lanStartup = new AbortController();
	const connectReceipts = new Map<string, LanReceipt>();

	const cancelLanStartup = () => {
		lanStartup.abort(new Error("Browser voice startup cancelled"));
		lanStartup = new AbortController();
		controls.cancelStartup();
	};
	controls.onChange = activity.onChange = () => lan?.publish();

	const stopLan = async () => {
		controls.cancelStartup();
		const current = lan;
		lan = undefined;
		await current?.close();
	};
	const runLan = (action: () => Promise<void>) => {
		const result = lanOperation.then(action, action);
		lanOperation = result.catch(() => {});
		return result;
	};
	const stop = async () => {
		cancelLanStartup();
		await runLan(stopLan);
		await controls.stop();
	};

	async function runServerAction(
		ctx: ExtensionContext,
		options: {
			serverAction?: "ensure" | "status" | "connect" | undefined;
			requestId?: string | undefined;
			browserRoute?: string | undefined;
			explicitUrl?: string | undefined;
		},
	): Promise<void> {
		const { serverAction, requestId, browserRoute, explicitUrl } = options;
		let browser: BrowserReceipt = browserRoute
			? { browserRoute, browserStatus: "error" }
			: {};
		const receipt = async (error?: unknown) => {
			const result: LanReceipt = {
				version: 1,
				requestId: requestId ?? "",
				action: serverAction ?? "status",
				sessionId: ctx.sessionManager.getSessionId(),
				terminalId: process.env["HC_TERMINAL_ID"] ?? null,
				provider: "grok",
				status: error !== undefined ? "error" : lan ? "running" : "stopped",
				running: !!lan,
				urls: lan ? [...lan.urls] : [],
				browserAttached: lan?.browserAttached() ?? false,
				...browser,
				...(error !== undefined
					? { error: error instanceof Error ? error.message : String(error) }
					: {}),
			};
			if (requestId && isVoiceRequestId(requestId)) {
				if (
					serverAction === "connect" &&
					connectReceipts.size < MAX_CONNECT_REQUESTS
				)
					connectReceipts.set(requestId.toLowerCase(), result);
				await writeLanReceipt(getAgentDir(), result);
			} else {
				ctx.ui.notify(
					error
						? (result.error ?? "LAN server failed")
						: lan
							? `Grok browser control:\n${lan.urls.join("\n")}`
							: "Grok browser control is stopped",
					error ? "error" : "info",
				);
			}
		};

		try {
			if (
				serverAction &&
				((requestId && !isVoiceRequestId(requestId)) ||
					(serverAction === "connect" && (!browserRoute || !requestId)))
			) {
				throw new Error(
					"Usage: /voice server ensure|status [UUID-v4-request-id] [grok|openai], or /voice server connect <browser-route> <UUID-v4-request-id> [server-url]",
				);
			}
			// A toggle during bind disables the pending listener, not its successor.
			const disable = !serverAction && Boolean(lan || pendingLanStarts);
			if (disable) cancelLanStartup();
			// Capture before enqueue: shutdown must invalidate queued starts too.
			const signal = lanStartup.signal;
			const startsLan = !disable && serverAction !== "status";
			if (startsLan) pendingLanStarts++;
			await runLan(async () => {
				try {
					signal.throwIfAborted();
					if (serverAction === "connect" && requestId) {
						const previous = connectReceipts.get(requestId.toLowerCase());
						if (previous) {
							await writeLanReceipt(getAgentDir(), {
								...previous,
								requestId,
							});
							return;
						}
						// Never evict a connect: forgetting it would permit another browser start.
						if (connectReceipts.size >= MAX_CONNECT_REQUESTS)
							throw new Error(
								"Voice request limit reached for this Pi session. Start a new session before submitting another request",
							);
						if (
							lan?.browserAttached() ||
							!["idle", "error"].includes(voice.state().status) ||
							controls.preparing ||
							isDictationBusy()
						)
							throw new Error(
								"Voice or a browser is already active. Inspect the existing call before connecting another browser",
							);
					}
					if (serverAction === "status" || (serverAction === "ensure" && lan)) {
						await receipt();
						return;
					}
					if (disable) {
						await stopLan();
						return;
					}
					if (!lan) {
						const { startLan: startLanServer } =
							await import("./lan/server.ts");
						signal.throwIfAborted();
						const started = await startLanServer({
							agentDir: getAgentDir(),
							port: getGrokConfig().port,
							callbacks: {
								cancelStartup: () => controls.cancelStartup(),
								start: (audio) => controls.startVoice(ctx, audio),
								startDictation: (audio) => controls.startDictation(ctx, audio),
								finishDictation: () => controls.finishDictation(),
								cancelDictation: () => controls.cancelDictation(),
								stop: () => controls.stop(),
								stopCall: () => controls.stopCall(),
								shutdownServer: () => {
									void stop().catch((error) =>
										ctx.ui.notify(
											`Grok browser control could not stop: ${error instanceof Error ? error.message : String(error)}`,
											"error",
										),
									);
								},
								theme: () => ctx.ui.theme,
								send: (text) => {
									activity.working();
									void voice
										.sendText(ctx, text)
										.catch((error) =>
											ctx.ui.notify(
												error instanceof Error ? error.message : String(error),
												"error",
											),
										);
								},
								state: () => ({
									...voice.state(),
									activity: getActivity(),
									dictation: dictation.state(),
								}),
								mute: (muted) => voice.mute(muted),
								settings: () =>
									grokSettingsSnapshot(
										getGrokConfig(),
										ctx.modelRegistry.getAvailable().map((model) => ({
											provider: model.provider,
											modelId: model.id,
										})),
									),
								configure: (patch) => {
									const full = deps.readConfig();
									const grok = normalizeGrokVoiceSection(
										patch,
										full.grok,
										true,
									);
									if (
										patch &&
										typeof patch === "object" &&
										Object.hasOwn(patch, "access")
									)
										validateAccess(ctx, grok.access);
									const saved = deps.writeConfig({ ...full, grok });
									if (!saved.ok) throw new Error(saved.error);
									return grok;
								},
							},
						});
						if (signal.aborted) {
							await started.close();
							signal.throwIfAborted();
						}
						lan = started;
					}
					if (serverAction === "connect" && browserRoute) {
						browser = await connectBrowserVoice(
							browserRoute,
							lan.urls,
							explicitUrl,
							signal,
						);
						if (browser.browserStatus !== "listening")
							throw new Error(
								browser.browserError ?? "Browser voice did not reach listening",
							);
					}
					if (serverAction) await receipt();
					else
						ctx.ui.notify(
							`Grok browser control:\n${lan.urls.join("\n")}\nTrusted LAN only; accept the local certificate on first visit.`,
							"info",
						);
				} catch (error) {
					if (serverAction === "connect")
						browser = {
							...browser,
							browserError:
								error instanceof Error ? error.message : String(error),
						};
					if (serverAction && requestId) await receipt(error);
					else throw error;
				}
			}).finally(() => {
				if (startsLan) pendingLanStarts--;
			});
		} catch (error) {
			if (serverAction && requestId && isVoiceRequestId(requestId)) {
				try {
					await receipt(error);
					return;
				} catch (receiptError) {
					ctx.ui.notify(
						`Voice receipt could not be written: ${receiptError instanceof Error ? receiptError.message : String(receiptError)}`,
						"error",
					);
					return;
				}
			}
			throw error;
		}
	}

	const cleanupSession = async () => {
		cancelLanStartup();
		try {
			await runLan(async () => {
				await stopLan();
				connectReceipts.clear();
			});
		} finally {
			await controls.stop();
			activity.reset();
		}
	};

	const activeAnnouncements = new Map<string, string>();

	return {
		provider: "grok",
		audioTransport: "pcm24",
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
		async handleStop() {
			await stop();
		},
		async handleSetup(ctx) {
			ctx.ui.notify(
				"Grok voice uses the bundled local audio helper automatically. Choose microphone and speaker in /voice → Voice → Audio devices.",
				"info",
			);
		},
		async handleCreate(ctx) {
			ctx.ui.notify(
				"Custom web apps are available with the OpenAI voice provider. Switch provider in /voice to use /voice create.",
				"info",
			);
		},
		async handleServer(ctx) {
			await runServerAction(ctx, {});
		},
		async handleServerEnsure(ctx, args) {
			await runServerAction(ctx, {
				serverAction: "ensure",
				requestId: args.requestId,
			});
		},
		async handleServerStatus(ctx, args) {
			await runServerAction(ctx, {
				serverAction: "status",
				requestId: args.requestId,
			});
		},
		async handleServerConnect(ctx, args) {
			await runServerAction(ctx, {
				serverAction: "connect",
				browserRoute: args.browserRoute,
				requestId: args.requestId,
				explicitUrl: args.explicitUrl,
			});
		},
		async handleShortcut(action: VoiceShortcutAction, ctx: ExtensionContext) {
			if (action === "voice") await controls.toggleVoice(ctx);
			else if (action === "dictate-toggle") await controls.toggleDictation(ctx);
			else if (action === "dictate-start") await controls.startDictation(ctx);
			else if (action === "dictate-finish") await controls.finishDictation();
			else if (action === "mute") voice.mute(!voice.state().muted);
			else if (action === "server") await runServerAction(ctx, {});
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
				await cleanupSession();
				return;
			}
			if (eventName === "session_shutdown") {
				handoff.reset();
				activeAnnouncements.clear();
				await cleanupSession();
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
				activity.working();
			} else if (eventName === "ui_prompt_start") {
				const title =
					isRecord(event) && typeof event["title"] === "string"
						? event["title"]
						: undefined;
				activity.waiting(title);
			} else if (eventName === "ui_prompt_end") {
				activity.promptEnded();
			} else if (eventName === "message_start" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant")
					voice.messageStarted();
			} else if (eventName === "message_update" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant") {
					const assistant = message as unknown as AssistantMessage;
					voice.stream(assistant);
					activity.message(assistant);
				}
			} else if (eventName === "message_end" && isRecord(event)) {
				const message = event["message"];
				if (isRecord(message) && message["role"] === "assistant") {
					const assistant = message as unknown as AssistantMessage;
					voice.message(assistant);
					activity.message(assistant);
				}
			} else if (eventName === "agent_settled") {
				voice.settled();
				activity.settled();
				handoff.notifySettled();
			} else if (eventName === "session_compact") {
				await voice.compacted(ctx);
			}
			handoff.publishEvent(eventName, event);
		},
		getLanStatus() {
			return {
				running: Boolean(lan),
				urls: lan ? [...lan.urls] : [],
			};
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
		isActive() {
			return (
				voice.state().status !== "idle" || isDictationBusy() || Boolean(lan)
			);
		},
		formatStatus(config: VoiceConfig) {
			const call = voice.state();
			const parts = [
				`Grok voice: ${call.status}`,
				`model ${config.grok.model}`,
				`voice ${config.grok.voice}`,
				...(call.muted ? ["mic muted"] : []),
				...(lan ? [`LAN on (${lan.urls.join(", ")})`] : []),
			];
			return parts.join(" · ");
		},
		async dispose() {
			handoff.reset();
			activeAnnouncements.clear();
			cancelLanStartup();
			try {
				await runLan(async () => {
					await stopLan();
					connectReceipts.clear();
				});
			} finally {
				await controls.dispose();
				activity.reset();
			}
		},
	};
}
