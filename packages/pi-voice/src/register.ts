import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import {
	isKeyRelease,
	isKeyRepeat,
	type KeyId,
	matchesKey,
	parseKey,
} from "@earendil-works/pi-tui";
import { normalizeVoiceProvider } from "./config/schema.ts";
import {
	getVoiceConfigPath,
	hasProjectVoiceOverride,
	readEffectiveVoiceConfig,
	readVoiceConfig,
	writeVoiceConfig,
} from "./config/store.ts";
import { filterVoiceContextMessages } from "./context-filter.ts";
import type {
	UnifiedLanControllerDeps,
	UnifiedLanControllerHandle,
	UnifiedLanStatus,
} from "./lan/bridge.ts";
import { registerVoiceLanService } from "./lan-service.ts";
import { LazyVoiceRuntime } from "./lazy-runtime.ts";
import {
	parseRealtimeVoicePrompt,
	REALTIME_VOICE_PROMPT_CHANNEL,
} from "./realtime-voice.ts";
import { VoiceRemoteApps } from "./remote-app.ts";
import { registerVoiceRenderers } from "./renderers.ts";
import {
	type VoiceAudioTransport,
	type VoiceConfig,
	type VoiceHandoffChannel,
	type VoicePiEventName,
	type VoiceProviderId,
	VOICE_PROVIDER_LABELS,
	VOICE_PROVIDERS,
} from "./types.ts";

const VOICE_HANDOFF_PROTOCOL = "@howaboua/pi/voice-handoff/v1";
const VOICE_HANDOFF_REQUEST = `${VOICE_HANDOFF_PROTOCOL}/request`;
const INITIAL_RELEASE_FALLBACK_MS = 650;
const REPEAT_RELEASE_FALLBACK_MS = 120;

const COMMAND_COMPLETIONS = [
	"provider",
	"provider openai",
	"provider grok",
	"provider gemini",
	"local",
	"realtime",
	"dictate",
	"dictation",
	"cancel",
	"mute",
	"stop",
	"setup",
	"create",
	"server",
	"server ensure",
	"server status",
	"server connect",
] as const;

interface VoiceHandoffDescriptor {
	protocol: typeof VOICE_HANDOFF_PROTOCOL;
	priority: number;
	audioTransport: VoiceAudioTransport;
	status(): { active: boolean; busy: boolean };
	depart(channel: VoiceHandoffChannel): Promise<void>;
	arrive(channel: VoiceHandoffChannel, continuity: string): Promise<void>;
}

interface VoiceHandoffRequest {
	protocol: typeof VOICE_HANDOFF_PROTOCOL;
	accept(service: VoiceHandoffDescriptor): void;
}

function isVoiceHandoffRequest(value: unknown): value is VoiceHandoffRequest {
	return Boolean(
		value &&
		typeof value === "object" &&
		"protocol" in value &&
		value.protocol === VOICE_HANDOFF_PROTOCOL &&
		"accept" in value &&
		typeof value.accept === "function",
	);
}

function keyIdentity(key: string | undefined): string | undefined {
	return key?.replace(/^(?:(?:ctrl|shift|alt|super)\+)+/, "");
}

function formatUnloadedStatus(
	config: VoiceConfig,
	lanStatus: UnifiedLanStatus,
): string {
	const providerLabel = VOICE_PROVIDER_LABELS[config.provider];
	const lanLabel = lanStatus.running
		? ` · LAN ${lanStatus.urls.join(", ")}`
		: "";
	return `Voice (${providerLabel}): idle${lanLabel} · /voice local, /voice dictate, /voice server, or /voice provider [openai|grok|gemini]`;
}

export function registerVoiceExtension(pi: ExtensionAPI): void {
	registerVoiceRenderers(pi);

	const getConfigPath = () => getVoiceConfigPath(getAgentDir());
	let cachedGlobalConfig = readVoiceConfig(getConfigPath());
	let currentContext: ExtensionContext | undefined;

	const refreshGlobalConfig = (): VoiceConfig => {
		cachedGlobalConfig = readVoiceConfig(getConfigPath());
		return cachedGlobalConfig;
	};

	const getEffectiveConfig = (
		ctx: ExtensionContext | undefined = currentContext,
	): VoiceConfig => {
		const configPath = getConfigPath();
		cachedGlobalConfig = readVoiceConfig(configPath);
		if (!ctx) return cachedGlobalConfig;
		return readEffectiveVoiceConfig({
			globalConfigPath: configPath,
			cwd: ctx.cwd,
			projectTrusted: ctx.isProjectTrusted(),
			projectDirName: CONFIG_DIR_NAME,
		});
	};

	const saveGlobalConfig = (
		next: VoiceConfig,
	): { ok: true } | { ok: false; error: string } => {
		const result = writeVoiceConfig(next, getConfigPath());
		if (result.ok) cachedGlobalConfig = next;
		return result;
	};

	const remoteApps = new VoiceRemoteApps(pi);

	// Lazily instantiated unified LAN server controller (zero eager ws/selfsigned imports).
	let lanController: UnifiedLanControllerHandle | undefined;
	let lanControllerPending: Promise<UnifiedLanControllerHandle> | undefined;
	let lanTargetProvider: VoiceProviderId | undefined;

	const ensureLanController = async (): Promise<UnifiedLanControllerHandle> => {
		if (lanController) return lanController;
		if (!lanControllerPending) {
			lanControllerPending = (async () => {
				const { createUnifiedLanController } =
					await import("./lan/controller.ts");
				const lanDeps: UnifiedLanControllerDeps = {
					pi,
					agentDir: getAgentDir(),
					configPath: getConfigPath(),
					remoteApps,
					getGlobalConfig: refreshGlobalConfig,
					getEffectiveConfig,
					writeGlobalConfig: saveGlobalConfig,
					onConfigChanged: (updated) => {
						cachedGlobalConfig = updated;
					},
					isAnyVoiceActive: () => lazyRuntime.isAnyVoiceActive(),
					getActiveVoiceProvider: () => {
						const loaded = lazyRuntime.current();
						return loaded && (loaded.isActive() || loaded.isBusy())
							? loaded.provider
							: undefined;
					},
					getProviderBridge: async (provider) => {
						const runtime = await lazyRuntime.getRuntime(provider);
						return runtime.createLanBridge();
					},
					getProviderBridgeIfLoaded: (provider) => {
						const loaded = lazyRuntime.current();
						return loaded?.provider === provider
							? loaded.createLanBridge()
							: undefined;
					},
					sendUserMessage: (text, ctx) =>
						pi.sendUserMessage(
							text,
							ctx.isIdle() ? undefined : { deliverAs: "steer" },
						),
				};
				const created = createUnifiedLanController(lanDeps);
				if (lanTargetProvider) created.setTargetProvider(lanTargetProvider);
				lanController = created;
				return created;
			})().finally(() => {
				lanControllerPending = undefined;
			});
		}
		return lanControllerPending;
	};

	const lanProxy: UnifiedLanControllerHandle = {
		status(): UnifiedLanStatus {
			if (lanController) return lanController.status();
			return {
				running: false,
				urls: [],
				browserAttached: false,
				targetProvider: lanTargetProvider ?? getEffectiveConfig().provider,
			};
		},
		async getStatus(): Promise<UnifiedLanStatus> {
			if (lanController) return lanController.getStatus();
			return this.status();
		},
		getTargetProvider(): VoiceProviderId {
			if (lanController) return lanController.getTargetProvider();
			return lanTargetProvider ?? getEffectiveConfig().provider;
		},
		setTargetProvider(provider: VoiceProviderId): void {
			lanTargetProvider = provider;
			lanController?.setTargetProvider(provider);
		},
		isAudioBusy(): boolean {
			return lanController?.isAudioBusy() ?? false;
		},
		hasActiveConversation(): boolean {
			return lanController?.hasActiveConversation() ?? false;
		},
		async setEnabled(
			enabled: boolean,
			ctx: ExtensionContext,
		): Promise<UnifiedLanStatus> {
			if (!enabled && !lanController) return this.status();
			const controller = await ensureLanController();
			return controller.setEnabled(enabled, ctx);
		},
		async runServerAction(ctx, action, options): Promise<void> {
			const controller = await ensureLanController();
			return controller.runServerAction(ctx, action, options);
		},
		async startCreate(ctx): Promise<void> {
			const controller = await ensureLanController();
			return controller.startCreate(ctx);
		},
		async prepareTakeover(ctx) {
			const controller = await ensureLanController();
			return controller.prepareTakeover(ctx);
		},
		async releaseForTakeover(ctx, offer, releaseAudio, verify) {
			if (!lanController) return undefined;
			return lanController.releaseForTakeover(ctx, offer, releaseAudio, verify);
		},
		piEvent(eventName, event): void {
			lanController?.piEvent(eventName, event);
		},
		agentStarted(): void {
			lanController?.agentStarted();
		},
		agentSettled(): void {
			lanController?.agentSettled();
		},
		assistantMessage(message): void {
			lanController?.assistantMessage(message);
		},
		uiPromptStarted(title): void {
			lanController?.uiPromptStarted(title);
		},
		uiPromptEnded(working): void {
			lanController?.uiPromptEnded(working);
		},
		async stop(ctx?: ExtensionContext): Promise<void> {
			if (!lanController) return;
			await lanController.stop(ctx);
		},
		async dispose(): Promise<void> {
			const current = lanController;
			lanController = undefined;
			if (current) await current.dispose();
		},
	};

	const lazyRuntime = new LazyVoiceRuntime(
		{
			pi,
			getGlobalConfig: refreshGlobalConfig,
			getEffectiveConfig,
			writeGlobalConfig: saveGlobalConfig,
			getConfigPath,
			getContext: () => currentContext,
			remoteApps,
			lan: lanProxy,
		},
		(updated) => {
			cachedGlobalConfig = updated;
			if (!lanProxy.isAudioBusy()) {
				lanProxy.setTargetProvider(updated.provider);
			}
		},
	);

	// LAN service broker (e.g. pi-pet) — starts unified LAN directly without loading or clobbering any voice runtime!
	registerVoiceLanService(pi, async (ctx) => {
		currentContext = ctx;
		const status = await lanProxy.setEnabled(true, ctx);
		return { running: status.running, urls: status.urls };
	});

	// Realtime voice prompt announcements (pi-ask, pi-shepherdr) — no-op when unloaded.
	pi.events.on(REALTIME_VOICE_PROMPT_CHANNEL, (value) => {
		const report = parseRealtimeVoicePrompt(value);
		if (!report) return;
		lazyRuntime.current()?.handlePromptAnnouncement(report);
	});

	// Handoff v1 negotiates media, not provider. PCM arrivals use Gemini when
	// selected on the destination; otherwise keep Grok as the PCM default.
	const createHandoffDescriptor = (
		selectProvider: () => VoiceProviderId,
		audioTransport: VoiceAudioTransport,
	): VoiceHandoffDescriptor => ({
		protocol: VOICE_HANDOFF_PROTOCOL,
		priority: 30,
		audioTransport,
		status: () => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (!loaded) {
				return { active: false, busy: lazyRuntime.isSwitching() };
			}
			if (loaded.provider === provider) {
				return loaded.handoffStatus();
			}
			return {
				active: false,
				busy: lazyRuntime.isSwitching() || loaded.isBusy() || loaded.isActive(),
			};
		},
		depart: async (channel) => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (!loaded || loaded.provider !== provider) {
				throw new Error("No active voice call to transfer");
			}
			await loaded.handoffDepart(channel);
		},
		arrive: async (channel, continuity) => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (
				loaded &&
				loaded.provider !== provider &&
				(loaded.isBusy() || loaded.isActive())
			) {
				throw new Error(
					`${loaded.provider} voice or dictation is active; stop it before transferring ${provider} voice`,
				);
			}
			const runtime = await lazyRuntime.getRuntime(provider);
			await runtime.handoffArrive(channel, continuity);
		},
	});

	const openaiHandoff = createHandoffDescriptor(() => "openai", "webrtc");
	const pcmHandoff = createHandoffDescriptor(() => {
		const loaded = lazyRuntime.current();
		if (
			loaded?.audioTransport === "pcm24" &&
			(loaded.isActive() || loaded.isBusy())
		)
			return loaded.provider;
		return getEffectiveConfig(currentContext).provider === "gemini"
			? "gemini"
			: "grok";
	}, "pcm24");
	const unregisterHandoff = pi.events.on(VOICE_HANDOFF_REQUEST, (value) => {
		if (!isVoiceHandoffRequest(value)) return;
		value.accept(openaiHandoff);
		value.accept(pcmHandoff);
	});

	// Shortcuts (read once at startup; /reload applies edits)
	const initialShortcuts = cachedGlobalConfig.shortcuts;
	const voiceShortcut = initialShortcuts.voice as KeyId | "";
	const dictationShortcut = initialShortcuts.dictation as KeyId | "";
	const muteShortcut = initialShortcuts.mute as KeyId | "";
	const serverShortcut = initialShortcuts.server as KeyId | "";

	let shortcutQueue = Promise.resolve();
	let removeTerminalInput: (() => void) | undefined;
	let dictationKeyDown: string | undefined;
	let dictationSessionSeq = 0;
	let activePushSeq: number | undefined;
	let pushStartedSeq: number | undefined;
	let releaseFallbackTimer: ReturnType<typeof setTimeout> | undefined;

	const enqueueShortcut = (
		ctx: ExtensionContext,
		action: () => Promise<void>,
	): Promise<void> => {
		currentContext = ctx;
		const next = shortcutQueue.then(action, action);
		shortcutQueue = next.catch((error: unknown) => {
			ctx.ui.notify(
				error instanceof Error ? error.message : String(error),
				"error",
			);
		});
		return shortcutQueue;
	};

	const clearReleaseFallback = (): void => {
		if (releaseFallbackTimer) clearTimeout(releaseFallbackTimer);
		releaseFallbackTimer = undefined;
	};

	const resetPushDictationState = (): void => {
		dictationKeyDown = undefined;
		activePushSeq = undefined;
		pushStartedSeq = undefined;
		clearReleaseFallback();
	};

	const finishPushDictation = (ctx: ExtensionContext): void => {
		if (!dictationKeyDown && activePushSeq === undefined) return;
		const releasedSeq = activePushSeq;
		dictationKeyDown = undefined;
		activePushSeq = undefined;
		clearReleaseFallback();
		// Only queue finish if dictate-start has already started for this press;
		// otherwise the in-flight start sees activePushSeq !== seq and aborts/finishes itself.
		if (releasedSeq !== undefined && pushStartedSeq === releasedSeq) {
			pushStartedSeq = undefined;
			void enqueueShortcut(ctx, async () => {
				const runtime = lazyRuntime.current();
				if (!runtime) return;
				await runtime.handleShortcut("dictate-finish", ctx);
			});
		}
	};

	const armReleaseFallback = (ctx: ExtensionContext, delay: number): void => {
		clearReleaseFallback();
		releaseFallbackTimer = setTimeout(() => finishPushDictation(ctx), delay);
	};

	if (voiceShortcut) {
		pi.registerShortcut(voiceShortcut, {
			description: "Toggle voice call",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const config = getEffectiveConfig(ctx);
					const runtime = await lazyRuntime.getRuntime(config.provider);
					await runtime.handleShortcut("voice", ctx);
				}),
		});
	}

	if (dictationShortcut) {
		pi.registerShortcut(dictationShortcut, {
			description: "Voice dictation (push or toggle)",
			handler: (ctx) => {
				currentContext = ctx;
				const config = getEffectiveConfig(ctx);
				if (config.shortcuts.dictationMode === "toggle") {
					resetPushDictationState();
					return enqueueShortcut(ctx, async () => {
						const latest = getEffectiveConfig(ctx);
						const runtime = await lazyRuntime.getRuntime(latest.provider);
						await runtime.handleShortcut("dictate-toggle", ctx);
					});
				}
				// Arm push-to-dictate state synchronously BEFORE awaiting lazy provider load
				// so a quick key release during dynamic import cancels cleanly instead of dropping.
				const seq = ++dictationSessionSeq;
				activePushSeq = seq;
				pushStartedSeq = undefined;
				dictationKeyDown = keyIdentity(dictationShortcut);
				armReleaseFallback(ctx, INITIAL_RELEASE_FALLBACK_MS);
				return enqueueShortcut(ctx, async () => {
					const latest = getEffectiveConfig(ctx);
					const runtime = await lazyRuntime.getRuntime(latest.provider);
					if (activePushSeq !== seq) return;
					pushStartedSeq = seq;
					try {
						await runtime.handleShortcut("dictate-start", ctx);
					} catch (error) {
						if (pushStartedSeq === seq) pushStartedSeq = undefined;
						throw error;
					}
					if (activePushSeq !== seq) {
						if (pushStartedSeq === seq) pushStartedSeq = undefined;
						await runtime.handleShortcut("dictate-finish", ctx);
					}
				});
			},
		});
	}

	if (muteShortcut) {
		pi.registerShortcut(muteShortcut, {
			description: "Toggle voice microphone mute",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const runtime = lazyRuntime.current();
					if (!runtime) return;
					await runtime.handleShortcut("mute", ctx);
				}),
		});
	}

	if (serverShortcut) {
		pi.registerShortcut(serverShortcut, {
			description: "Toggle voice browser control server",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const running = lanProxy.status().running;
					if (running) {
						await lanProxy.setEnabled(false, ctx);
						ctx.ui.notify("Voice control server stopped", "info");
						return;
					}
					const config = getEffectiveConfig(ctx);
					if (!lanProxy.isAudioBusy()) {
						lanProxy.setTargetProvider(config.provider);
					}
					const status = await lanProxy.setEnabled(true, ctx);
					ctx.ui.notify(
						`Voice browser control:\n${status.urls.join("\n")}\nTrusted LAN only; accept the local certificate on first visit.`,
						"info",
					);
				}),
		});
	}

	// Unified /voice command
	pi.registerCommand("voice", {
		description: "Control realtime voice, dictation, and LAN browser remote",
		getArgumentCompletions: (prefix) => {
			const normalized = prefix.trim().toLowerCase();
			return COMMAND_COMPLETIONS.filter((item) =>
				item.startsWith(normalized),
			).map((value) => ({ label: value, value }));
		},
		handler: async (args, ctx) => {
			currentContext = ctx;
			const effectiveConfig = getEffectiveConfig(ctx);
			const trimmed = args.trim();
			if (!trimmed) {
				if (!ctx.hasUI) {
					const loaded = lazyRuntime.current();
					ctx.ui.notify(
						loaded
							? loaded.formatStatus(effectiveConfig)
							: formatUnloadedStatus(effectiveConfig, lanProxy.status()),
						"info",
					);
					return;
				}
				const { openVoiceSettingsModal } = await import("./settings/modal.ts");
				await openVoiceSettingsModal({
					pi,
					ctx,
					getConfig: () => cachedGlobalConfig,
					readConfig: refreshGlobalConfig,
					saveConfig: (next) => {
						const result = saveGlobalConfig(next);
						if (!result.ok) {
							ctx.ui.notify(
								`Could not save voice settings: ${result.error}`,
								"error",
							);
							return false;
						}
						return true;
					},
					hasProjectOverride: () =>
						hasProjectVoiceOverride({
							cwd: ctx.cwd,
							projectTrusted: ctx.isProjectTrusted(),
							projectDirName: CONFIG_DIR_NAME,
						}),
					getRuntimeIfLoaded: () => lazyRuntime.current(),
					ensureRuntime: (provider) => lazyRuntime.getRuntime(provider),
					switchProvider: (nextProvider) =>
						lazyRuntime.switchProvider(nextProvider),
					getLanStatus: () => lanProxy.status(),
					setLanEnabled: (enabled) => lanProxy.setEnabled(enabled, ctx),
				});
				return;
			}

			const tokens = trimmed.split(/\s+/);
			const subcommand = (tokens[0] ?? "").toLowerCase();
			const rest = tokens.slice(1);

			try {
				if (subcommand === "provider") {
					if (rest.length === 0) {
						ctx.ui.notify(
							`Active voice provider: ${effectiveConfig.provider}. Use /voice provider [${VOICE_PROVIDERS.join("|")}].`,
							"info",
						);
						return;
					}
					const nextProvider = normalizeVoiceProvider(rest[0]?.toLowerCase());
					if (!nextProvider || rest.length > 1) {
						ctx.ui.notify(
							"Usage: /voice provider [openai|grok|gemini]",
							"warning",
						);
						return;
					}
					await lazyRuntime.switchProvider(nextProvider);
					ctx.ui.notify(
						`Voice provider set to ${VOICE_PROVIDER_LABELS[nextProvider]}`,
						"info",
					);
					return;
				}

				if (subcommand === "server") {
					await handleServerSubcommand(
						rest,
						effectiveConfig,
						ctx,
						lazyRuntime,
						lanProxy,
					);
					return;
				}

				if (rest.length > 0) {
					ctx.ui.notify(
						"Usage: /voice [provider|local|dictate|cancel|mute|stop|setup|create|server]",
						"warning",
					);
					return;
				}

				switch (subcommand) {
					case "local":
					case "realtime": {
						const runtime = await lazyRuntime.getRuntime(
							effectiveConfig.provider,
						);
						await runtime.handleLocal(ctx);
						return;
					}
					case "dictate":
					case "dictation": {
						const runtime = await lazyRuntime.getRuntime(
							effectiveConfig.provider,
						);
						await runtime.handleDictate(ctx);
						return;
					}
					case "cancel": {
						const loaded = lazyRuntime.current();
						if (!loaded) {
							ctx.ui.notify("No active dictation to cancel", "info");
							return;
						}
						await loaded.handleCancel(ctx);
						return;
					}
					case "mute": {
						const loaded = lazyRuntime.current();
						if (!loaded) {
							ctx.ui.notify("No active voice call to mute", "info");
							return;
						}
						await loaded.handleMute(ctx);
						return;
					}
					case "stop": {
						const loaded = lazyRuntime.current();
						const lanRunning = lanProxy.status().running;
						if (!loaded && !lanRunning) {
							ctx.ui.notify("Voice is already stopped.", "info");
							return;
						}
						const wasVoiceActive = Boolean(
							loaded && (loaded.isActive() || loaded.isBusy()),
						);
						if (loaded) await loaded.handleStop(ctx);
						if (lanRunning) {
							await lanProxy.stop(ctx);
							if (!wasVoiceActive) {
								ctx.ui.notify("Voice control server stopped", "info");
							}
						}
						return;
					}
					case "setup": {
						const runtime = await lazyRuntime.getRuntime(
							effectiveConfig.provider,
						);
						await runtime.handleSetup(ctx);
						return;
					}
					case "create": {
						await ctx.waitForIdle();
						await lanProxy.startCreate(ctx);
						return;
					}
					default:
						ctx.ui.notify(
							"Usage: /voice [provider|local|dictate|cancel|mute|stop|setup|create|server]",
							"warning",
						);
				}
			} catch (error) {
				ctx.ui.notify(
					error instanceof Error ? error.message : String(error),
					"error",
				);
			}
		},
	});

	// Lightweight context filter (always active for historical & live sessions)
	pi.on("context", async (event) => ({
		messages: filterVoiceContextMessages(event.messages),
	}));

	// Session lifecycle & terminal input handling
	pi.on("session_start", async (event, ctx) => {
		currentContext = ctx;
		refreshGlobalConfig();
		removeTerminalInput?.();
		resetPushDictationState();
		if (ctx.hasUI) {
			removeTerminalInput = ctx.ui.onTerminalInput((data) => {
				if (
					((voiceShortcut && matchesKey(data, voiceShortcut)) ||
						(muteShortcut && matchesKey(data, muteShortcut)) ||
						(serverShortcut && matchesKey(data, serverShortcut))) &&
					isKeyRepeat(data)
				) {
					return { consume: true };
				}
				const mode = cachedGlobalConfig.shortcuts.dictationMode;
				if (mode !== "push") {
					resetPushDictationState();
				}
				if (
					mode === "push" &&
					dictationKeyDown &&
					keyIdentity(parseKey(data)) === dictationKeyDown
				) {
					if (isKeyRelease(data)) finishPushDictation(ctx);
					else if (dictationShortcut && matchesKey(data, dictationShortcut)) {
						armReleaseFallback(ctx, REPEAT_RELEASE_FALLBACK_MS);
					}
					return { consume: true };
				}
				if (dictationShortcut && matchesKey(data, dictationShortcut)) {
					if (isKeyRepeat(data) || isKeyRelease(data)) {
						return { consume: true };
					}
				}
				return lazyRuntime.current()?.handleTerminalInput?.(data, ctx);
			});
		}
		await lanProxy.stop(ctx);
		const loaded = lazyRuntime.current();
		if (!loaded) return;
		await loaded.handlePiEvent("session_start", event, ctx);
	});

	pi.on("session_shutdown", async (event, ctx) => {
		currentContext = ctx;
		unregisterHandoff();
		removeTerminalInput?.();
		removeTerminalInput = undefined;
		resetPushDictationState();
		const failures: unknown[] = [];
		try {
			await lanProxy.dispose();
		} catch (error) {
			failures.push(error);
		}
		const loaded = lazyRuntime.current();
		try {
			if (loaded) {
				await loaded.handlePiEvent("session_shutdown", event, ctx);
			}
		} catch (error) {
			failures.push(error);
		}
		try {
			await lazyRuntime.dispose();
		} catch (error) {
			failures.push(error);
		} finally {
			currentContext = undefined;
		}
		if (failures.length === 1) throw failures[0];
		if (failures.length > 1) {
			throw new AggregateError(failures, "Voice shutdown failed");
		}
	});

	// Thin event forwarding hooks — immediate no-op when neither provider nor LAN is loaded.
	const forward = async (
		eventName: VoicePiEventName,
		event: unknown,
		ctx: ExtensionContext,
	): Promise<void> => {
		currentContext = ctx;
		if (lanController) {
			if (eventName === "agent_start") lanController.agentStarted();
			else if (eventName === "agent_settled") lanController.agentSettled();
			else if (
				eventName === "message_end" &&
				event &&
				typeof event === "object" &&
				"message" in event &&
				event.message &&
				typeof event.message === "object" &&
				"role" in event.message &&
				event.message.role === "assistant"
			) {
				lanController.assistantMessage(event.message);
			} else if (
				eventName === "ui_prompt_start" &&
				event &&
				typeof event === "object" &&
				"title" in event &&
				typeof event.title === "string"
			) {
				lanController.uiPromptStarted(event.title);
			} else if (eventName === "ui_prompt_end") {
				lanController.uiPromptEnded(!ctx.isIdle());
			}
			if (eventName === "turn_end" && event && typeof event === "object") {
				const turnEvent = event as Record<string, unknown>;
				lanController.piEvent("turn_end", {
					type: turnEvent["type"],
					turnIndex: turnEvent["turnIndex"],
					message: turnEvent["message"],
					toolResults: turnEvent["toolResults"],
					messageEntryId: turnEvent["messageEntryId"],
					toolResultEntryIds: turnEvent["toolResultEntryIds"],
					outcome: turnEvent["outcome"],
				});
			} else if (
				eventName !== "session_tree" &&
				eventName !== "session_before_compact"
			) {
				lanController.piEvent(eventName, event);
			}
		}
		const loaded = lazyRuntime.current();
		if (!loaded) return;
		await loaded.handlePiEvent(eventName, event, ctx);
	};

	pi.on("session_tree", (event, ctx) => forward("session_tree", event, ctx));
	pi.on("session_info_changed", (event, ctx) =>
		forward("session_info_changed", event, ctx),
	);
	pi.on("session_before_compact", (event, ctx) =>
		forward("session_before_compact", event, ctx),
	);
	pi.on("session_compact", (event, ctx) =>
		forward("session_compact", event, ctx),
	);
	pi.on("input", (event, ctx) => forward("input", event, ctx));
	pi.on("agent_start", (event, ctx) => forward("agent_start", event, ctx));
	pi.on("agent_end", (event, ctx) => forward("agent_end", event, ctx));
	pi.on("agent_settled", (event, ctx) => forward("agent_settled", event, ctx));
	pi.on("turn_start", (event, ctx) => forward("turn_start", event, ctx));
	pi.on("turn_end", (event, ctx) => forward("turn_end", event, ctx));
	pi.on("message_start", (event, ctx) => forward("message_start", event, ctx));
	pi.on("message_update", (event, ctx) =>
		forward("message_update", event, ctx),
	);
	pi.on("message_end", (event, ctx) => forward("message_end", event, ctx));
	pi.on("tool_call", (event, ctx) => forward("tool_call", event, ctx));
	pi.on("tool_result", (event, ctx) => forward("tool_result", event, ctx));
	pi.on("tool_execution_start", (event, ctx) =>
		forward("tool_execution_start", event, ctx),
	);
	pi.on("tool_execution_update", (event, ctx) =>
		forward("tool_execution_update", event, ctx),
	);
	pi.on("tool_execution_end", (event, ctx) =>
		forward("tool_execution_end", event, ctx),
	);
	pi.on("model_select", (event, ctx) => forward("model_select", event, ctx));
	pi.on("thinking_level_select", (event, ctx) =>
		forward("thinking_level_select", event, ctx),
	);
	pi.on("ui_prompt_start", (event, ctx) =>
		forward("ui_prompt_start", event, ctx),
	);
	pi.on("ui_prompt_end", (event, ctx) => forward("ui_prompt_end", event, ctx));
}

async function handleServerSubcommand(
	rest: string[],
	config: VoiceConfig,
	ctx: ExtensionContext,
	lazyRuntime: LazyVoiceRuntime,
	lanProxy: UnifiedLanControllerHandle,
): Promise<void> {
	if (rest.length === 0) {
		const running = lanProxy.status().running;
		if (running) {
			await lanProxy.setEnabled(false, ctx);
			ctx.ui.notify("Voice control server stopped", "info");
			return;
		}
		if (!lanProxy.isAudioBusy()) {
			lanProxy.setTargetProvider(config.provider);
		}
		const status = await lanProxy.setEnabled(true, ctx);
		ctx.ui.notify(
			`Voice browser control:\n${status.urls.join("\n")}\nTrusted LAN only; accept the local certificate on first visit.`,
			"info",
		);
		return;
	}

	const operation = (rest[0] ?? "").toLowerCase();
	const args = rest.slice(1);

	if (operation === "ensure" || operation === "status") {
		if (args.length > 2) {
			ctx.ui.notify(
				"Usage: /voice server ensure|status [UUID-v4] [openai|grok|gemini]",
				"warning",
			);
			return;
		}
		let requestId: string | undefined;
		let explicitProvider: VoiceProviderId | undefined;
		const [first, second] = args;
		if (second !== undefined) {
			const parsedProvider = normalizeVoiceProvider(second.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /voice server ensure|status [UUID-v4] [openai|grok|gemini]",
					"warning",
				);
				return;
			}
			requestId = first;
			explicitProvider = parsedProvider;
		} else if (first !== undefined) {
			const maybeProvider = normalizeVoiceProvider(first.toLowerCase());
			if (maybeProvider) explicitProvider = maybeProvider;
			else requestId = first;
		}

		const { isVoiceRequestId, writeLanReceipt } =
			await import("./lan/receipt.ts");
		if (requestId !== undefined && !isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /voice server ensure|status [UUID-v4] [openai|grok|gemini]",
				"warning",
			);
			return;
		}

		const emitReceipt = async (options: {
			provider: VoiceProviderId;
			status: UnifiedLanStatus;
			error?: string | undefined;
		}): Promise<void> => {
			if (requestId) {
				await writeLanReceipt(getAgentDir(), {
					version: 1,
					requestId,
					action: operation,
					sessionId: ctx.sessionManager.getSessionId(),
					terminalId: process.env["HC_TERMINAL_ID"] ?? null,
					provider: options.provider,
					status:
						options.error !== undefined
							? "error"
							: options.status.running
								? "running"
								: "stopped",
					running: options.status.running,
					urls: options.status.urls,
					browserAttached: options.status.browserAttached,
					...(options.error !== undefined ? { error: options.error } : {}),
				});
			} else if (options.error !== undefined) {
				ctx.ui.notify(options.error, "error");
			} else {
				ctx.ui.notify(
					options.status.running
						? `Voice control server is running:\n${options.status.urls.join("\n")}`
						: "Voice control server is stopped",
					"info",
				);
			}
		};

		// Pure read-only status: NEVER loads or disposes any provider runtime!
		if (operation === "status") {
			const status = await lanProxy.getStatus();
			const provider =
				explicitProvider ??
				(status.running ? status.targetProvider : config.provider);
			await emitReceipt({ provider, status });
			return;
		}

		// Ensure: refuse cleanly if another provider currently has an active voice/dictation call.
		const targetProvider = explicitProvider ?? config.provider;
		const loaded = lazyRuntime.current();
		const activeOtherRuntime =
			loaded &&
			loaded.provider !== targetProvider &&
			(loaded.isActive() || loaded.isBusy())
				? loaded.provider
				: undefined;
		const activeOtherLan =
			lanProxy.isAudioBusy() && lanProxy.getTargetProvider() !== targetProvider
				? lanProxy.getTargetProvider()
				: undefined;
		const conflictingProvider = activeOtherRuntime ?? activeOtherLan;
		if (conflictingProvider) {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: `A voice call is active on ${conflictingProvider}. Stop it before starting ${targetProvider}.`,
			});
			return;
		}

		if (ctx.mode !== "tui") {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: "Voice server requires interactive TUI mode",
			});
			return;
		}

		try {
			lanProxy.setTargetProvider(targetProvider);
			const status = await lanProxy.setEnabled(true, ctx);
			await emitReceipt({ provider: targetProvider, status });
		} catch (error) {
			const status = await lanProxy.getStatus();
			await emitReceipt({
				provider: targetProvider,
				status,
				error: error instanceof Error ? error.message : String(error),
			});
		}
		return;
	}

	if (operation === "connect") {
		const [browserRoute, requestId, third, fourth, ...extra] = args;
		if (!browserRoute || !requestId || extra.length > 0) {
			ctx.ui.notify(
				"Usage: /voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
				"warning",
			);
			return;
		}
		let explicitUrl: string | undefined;
		let targetProvider: VoiceProviderId = config.provider;
		if (fourth !== undefined) {
			const parsedProvider = normalizeVoiceProvider(fourth.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
					"warning",
				);
				return;
			}
			explicitUrl = third;
			targetProvider = parsedProvider;
		} else if (third !== undefined) {
			const maybeProvider = normalizeVoiceProvider(third.toLowerCase());
			if (maybeProvider) targetProvider = maybeProvider;
			else explicitUrl = third;
		}

		const { isVoiceRequestId, writeLanReceipt } =
			await import("./lan/receipt.ts");
		if (!isVoiceRequestId(requestId)) {
			ctx.ui.notify(
				"Usage: /voice server connect <browser-route> <UUID-v4> [url] [openai|grok|gemini]",
				"warning",
			);
			return;
		}

		if (lanProxy.isAudioBusy() || lazyRuntime.isAnyVoiceActive()) {
			const status = await lanProxy.getStatus();
			const failure =
				"Voice or a browser is already active. Inspect the existing call before connecting another browser";
			await writeLanReceipt(getAgentDir(), {
				version: 1,
				requestId,
				action: "connect",
				sessionId: ctx.sessionManager.getSessionId(),
				terminalId: process.env["HC_TERMINAL_ID"] ?? null,
				provider: targetProvider,
				status: "error",
				running: status.running,
				urls: status.urls,
				browserAttached: status.browserAttached,
				browserRoute,
				browserStatus: "error",
				browserError: failure,
				error: failure,
			});
			return;
		}

		lanProxy.setTargetProvider(targetProvider);
		await lanProxy.runServerAction(ctx, "connect", {
			browserRoute,
			requestId,
			explicitUrl,
			provider: targetProvider,
		});
		return;
	}

	ctx.ui.notify(
		"Usage: /voice server [ensure|status [UUID-v4] [openai|grok|gemini] | connect <route> <UUID-v4> [url] [openai|grok|gemini]]",
		"warning",
	);
}
