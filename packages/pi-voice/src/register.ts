import {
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
	readVoiceConfig,
	writeVoiceConfig,
} from "./config/store.ts";
import { filterVoiceContextMessages } from "./context-filter.ts";
import { registerVoiceLanService } from "./lan-service.ts";
import { LazyVoiceRuntime } from "./lazy-runtime.ts";
import {
	parseRealtimeVoicePrompt,
	REALTIME_VOICE_PROMPT_CHANNEL,
} from "./realtime-voice.ts";
import { VoiceRemoteApps } from "./remote-app.ts";
import { registerVoiceRenderers } from "./renderers.ts";
import type {
	VoiceAudioTransport,
	VoiceConfig,
	VoiceHandoffChannel,
	VoicePiEventName,
	VoiceProviderId,
} from "./types.ts";

const VOICE_HANDOFF_PROTOCOL = "@howaboua/pi/voice-handoff/v1";
const VOICE_HANDOFF_REQUEST = `${VOICE_HANDOFF_PROTOCOL}/request`;
const INITIAL_RELEASE_FALLBACK_MS = 650;
const REPEAT_RELEASE_FALLBACK_MS = 120;

const COMMAND_COMPLETIONS = [
	"provider",
	"provider openai",
	"provider grok",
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

function formatUnloadedStatus(config: VoiceConfig): string {
	const providerLabel = config.provider === "grok" ? "Grok" : "OpenAI";
	return `Voice (${providerLabel}): idle · /voice local, /voice dictate, /voice server, or /voice provider [openai|grok]`;
}

export function registerVoiceExtension(pi: ExtensionAPI): void {
	registerVoiceRenderers(pi);

	const getConfigPath = () => getVoiceConfigPath(getAgentDir());
	let cachedConfig = readVoiceConfig(getConfigPath());
	let currentContext: ExtensionContext | undefined;

	const refreshConfig = (): VoiceConfig => {
		cachedConfig = readVoiceConfig(getConfigPath());
		return cachedConfig;
	};

	const saveConfig = (
		next: VoiceConfig,
	): { ok: true } | { ok: false; error: string } => {
		const result = writeVoiceConfig(next, getConfigPath());
		if (result.ok) cachedConfig = next;
		return result;
	};

	const remoteApps = new VoiceRemoteApps(pi);

	const lazyRuntime = new LazyVoiceRuntime(
		{
			pi,
			getConfig: () => cachedConfig,
			readConfig: refreshConfig,
			writeConfig: saveConfig,
			getConfigPath,
			getContext: () => currentContext,
			remoteApps,
		},
		(updated) => {
			cachedConfig = updated;
		},
	);

	// LAN service broker (e.g. pi-pet) — lazily loads OpenAI provider only on demand.
	registerVoiceLanService(pi, async (ctx) => {
		currentContext = ctx;
		const runtime = await lazyRuntime.getRuntime("openai");
		if (!runtime.ensureLanService) {
			throw new Error("OpenAI voice LAN service is unavailable.");
		}
		return runtime.ensureLanService(ctx);
	});

	// Realtime voice prompt announcements (pi-ask, pi-shepherdr) — no-op when unloaded.
	pi.events.on(REALTIME_VOICE_PROMPT_CHANNEL, (value) => {
		const report = parseRealtimeVoicePrompt(value);
		if (!report) return;
		lazyRuntime.current()?.handlePromptAnnouncement(report);
	});

	// Voice handoff broker — registers both transports ("webrtc" = OpenAI, "pcm24" = Grok)
	// with shared mutual-exclusion busy state and lazy arrival loading.
	const createHandoffDescriptor = (
		provider: VoiceProviderId,
		audioTransport: VoiceAudioTransport,
	): VoiceHandoffDescriptor => ({
		protocol: VOICE_HANDOFF_PROTOCOL,
		priority: 30,
		audioTransport,
		status: () => {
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
			const loaded = lazyRuntime.current();
			if (!loaded || loaded.provider !== provider) {
				throw new Error("No active voice call to transfer");
			}
			await loaded.handoffDepart(channel);
		},
		arrive: async (channel, continuity) => {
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

	const openaiHandoff = createHandoffDescriptor("openai", "webrtc");
	const grokHandoff = createHandoffDescriptor("grok", "pcm24");
	const unregisterHandoff = pi.events.on(VOICE_HANDOFF_REQUEST, (value) => {
		if (!isVoiceHandoffRequest(value)) return;
		value.accept(openaiHandoff);
		value.accept(grokHandoff);
	});

	// Shortcuts (read once at startup; /reload applies edits)
	const initialShortcuts = cachedConfig.shortcuts;
	const voiceShortcut = initialShortcuts.voice as KeyId | "";
	const dictationShortcut = initialShortcuts.dictation as KeyId | "";
	const muteShortcut = initialShortcuts.mute as KeyId | "";
	const serverShortcut = initialShortcuts.server as KeyId | "";

	let shortcutQueue = Promise.resolve();
	let removeTerminalInput: (() => void) | undefined;
	let dictationKeyDown: string | undefined;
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

	const finishPushDictation = (ctx: ExtensionContext): void => {
		if (!dictationKeyDown) return;
		dictationKeyDown = undefined;
		clearReleaseFallback();
		void enqueueShortcut(ctx, async () => {
			const runtime = lazyRuntime.current();
			if (!runtime) return;
			await runtime.handleShortcut("dictate-finish", ctx);
		});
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
					const config = refreshConfig();
					const runtime = await lazyRuntime.getRuntime(config.provider);
					await runtime.handleShortcut("voice", ctx);
				}),
		});
	}

	if (dictationShortcut) {
		pi.registerShortcut(dictationShortcut, {
			description: "Voice dictation (push or toggle)",
			handler: (ctx) =>
				enqueueShortcut(ctx, async () => {
					const config = refreshConfig();
					const runtime = await lazyRuntime.getRuntime(config.provider);
					if (config.shortcuts.dictationMode === "toggle") {
						dictationKeyDown = undefined;
						clearReleaseFallback();
						await runtime.handleShortcut("dictate-toggle", ctx);
					} else {
						dictationKeyDown = keyIdentity(dictationShortcut);
						armReleaseFallback(ctx, INITIAL_RELEASE_FALLBACK_MS);
						await runtime.handleShortcut("dictate-start", ctx);
					}
				}),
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
					const config = refreshConfig();
					const runtime = await lazyRuntime.getRuntime(config.provider);
					await runtime.handleShortcut("server", ctx);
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
			const config = refreshConfig();
			const trimmed = args.trim();
			if (!trimmed) {
				if (!ctx.hasUI) {
					const loaded = lazyRuntime.current();
					ctx.ui.notify(
						loaded ? loaded.formatStatus(config) : formatUnloadedStatus(config),
						"info",
					);
					return;
				}
				const { openVoiceSettingsModal } = await import("./settings/modal.ts");
				await openVoiceSettingsModal({
					pi,
					ctx,
					getConfig: () => cachedConfig,
					readConfig: refreshConfig,
					saveConfig: (next) => {
						const result = saveConfig(next);
						if (!result.ok) {
							ctx.ui.notify(
								`Could not save voice settings: ${result.error}`,
								"error",
							);
							return false;
						}
						return true;
					},
					getRuntimeIfLoaded: () => lazyRuntime.current(),
					ensureRuntime: (provider) => lazyRuntime.getRuntime(provider),
					switchProvider: (nextProvider) =>
						lazyRuntime.switchProvider(nextProvider),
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
							`Active voice provider: ${config.provider}. Use /voice provider openai or /voice provider grok.`,
							"info",
						);
						return;
					}
					const nextProvider = normalizeVoiceProvider(rest[0]?.toLowerCase());
					if (!nextProvider || rest.length > 1) {
						ctx.ui.notify("Usage: /voice provider [openai|grok]", "warning");
						return;
					}
					await lazyRuntime.switchProvider(nextProvider);
					ctx.ui.notify(
						`Voice provider set to ${nextProvider === "grok" ? "Grok" : "OpenAI"}`,
						"info",
					);
					return;
				}

				if (subcommand === "server") {
					await handleServerSubcommand(rest, config, ctx, lazyRuntime);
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
						const runtime = await lazyRuntime.getRuntime(config.provider);
						await runtime.handleLocal(ctx);
						return;
					}
					case "dictate":
					case "dictation": {
						const runtime = await lazyRuntime.getRuntime(config.provider);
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
						if (!loaded) {
							ctx.ui.notify("Voice is already stopped", "info");
							return;
						}
						await loaded.handleStop(ctx);
						return;
					}
					case "setup": {
						const runtime = await lazyRuntime.getRuntime(config.provider);
						await runtime.handleSetup(ctx);
						return;
					}
					case "create": {
						const runtime = await lazyRuntime.getRuntime(config.provider);
						await runtime.handleCreate(ctx);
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
		refreshConfig();
		removeTerminalInput?.();
		dictationKeyDown = undefined;
		clearReleaseFallback();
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
				const mode = cachedConfig.shortcuts.dictationMode;
				if (mode !== "push") {
					dictationKeyDown = undefined;
					clearReleaseFallback();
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
		const loaded = lazyRuntime.current();
		if (!loaded) return;
		await loaded.handlePiEvent("session_start", event, ctx);
	});

	pi.on("session_shutdown", async (event, ctx) => {
		currentContext = ctx;
		unregisterHandoff();
		removeTerminalInput?.();
		removeTerminalInput = undefined;
		dictationKeyDown = undefined;
		clearReleaseFallback();
		const loaded = lazyRuntime.current();
		try {
			if (loaded) {
				await loaded.handlePiEvent("session_shutdown", event, ctx);
			}
		} finally {
			await lazyRuntime.dispose();
			currentContext = undefined;
		}
	});

	// Thin event forwarding hooks — immediate no-op when no provider is loaded.
	const forward = async (
		eventName: VoicePiEventName,
		event: unknown,
		ctx: ExtensionContext,
	): Promise<void> => {
		currentContext = ctx;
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
): Promise<void> {
	if (rest.length === 0) {
		const runtime = await lazyRuntime.getRuntime(config.provider);
		await runtime.handleServer(ctx);
		return;
	}
	const operation = (rest[0] ?? "").toLowerCase();
	const args = rest.slice(1);

	if (operation === "ensure" || operation === "status") {
		if (args.length > 2) {
			ctx.ui.notify(
				"Usage: /voice server ensure|status [UUID-v4] [openai|grok]",
				"warning",
			);
			return;
		}
		let requestId: string | undefined;
		let provider: VoiceProviderId = config.provider;
		const [first, second] = args;
		if (second !== undefined) {
			const parsedProvider = normalizeVoiceProvider(second.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /voice server ensure|status [UUID-v4] [openai|grok]",
					"warning",
				);
				return;
			}
			requestId = first;
			provider = parsedProvider;
		} else if (first !== undefined) {
			const maybeProvider = normalizeVoiceProvider(first.toLowerCase());
			if (maybeProvider) provider = maybeProvider;
			else requestId = first;
		}
		const runtime = await lazyRuntime.getRuntime(provider);
		if (operation === "ensure") {
			await runtime.handleServerEnsure(ctx, { requestId });
		} else {
			await runtime.handleServerStatus(ctx, { requestId });
		}
		return;
	}

	if (operation === "connect") {
		const [browserRoute, requestId, third, fourth, ...extra] = args;
		if (!browserRoute || !requestId || extra.length > 0) {
			ctx.ui.notify(
				"Usage: /voice server connect <browser-route> <UUID-v4> [url] [openai|grok]",
				"warning",
			);
			return;
		}
		let explicitUrl: string | undefined;
		let provider: VoiceProviderId = config.provider;
		if (fourth !== undefined) {
			const parsedProvider = normalizeVoiceProvider(fourth.toLowerCase());
			if (!parsedProvider) {
				ctx.ui.notify(
					"Usage: /voice server connect <browser-route> <UUID-v4> [url] [openai|grok]",
					"warning",
				);
				return;
			}
			explicitUrl = third;
			provider = parsedProvider;
		} else if (third !== undefined) {
			const maybeProvider = normalizeVoiceProvider(third.toLowerCase());
			if (maybeProvider) provider = maybeProvider;
			else explicitUrl = third;
		}
		const runtime = await lazyRuntime.getRuntime(provider);
		await runtime.handleServerConnect(ctx, {
			browserRoute,
			requestId,
			explicitUrl,
		});
		return;
	}

	ctx.ui.notify(
		"Usage: /voice server [ensure|status [UUID-v4] [openai|grok] | connect <route> <UUID-v4> [url] [openai|grok]]",
		"warning",
	);
}
