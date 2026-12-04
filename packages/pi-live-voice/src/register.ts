import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { registerVoiceCommands } from "./commands.ts";
import {
	getVoiceConfigPath,
	readEffectiveVoiceConfig,
	readVoiceConfig,
	writeVoiceConfig,
} from "./config/store.ts";
import { filterVoiceContextMessages } from "./context-filter.ts";
import { registerVoiceHandoff } from "./handoff-registration.ts";
import { createLazyVoiceLanController } from "./lan/lazy-controller.ts";
import { registerVoiceLanService } from "./lan-service.ts";
import { LazyVoiceRuntime } from "./lazy-runtime.ts";
import {
	parseRealtimeVoicePrompt,
	REALTIME_VOICE_PROMPT_CHANNEL,
} from "./realtime-voice.ts";
import { VoiceRemoteApps } from "./remote-app.ts";
import { registerVoiceRenderers } from "./renderers.ts";
import { registerVoiceShortcuts } from "./shortcuts.ts";
import type { VoiceConfig, VoicePiEventName } from "./types.ts";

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

	const lanProxy = createLazyVoiceLanController(
		() => ({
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
		}),
		() => getEffectiveConfig().provider,
	);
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

	const setContext = (ctx: ExtensionContext): void => {
		currentContext = ctx;
	};
	const getCachedConfig = () => cachedGlobalConfig;
	const unregisterHandoff = registerVoiceHandoff(
		pi,
		lazyRuntime,
		() => getEffectiveConfig().provider,
	);
	const shortcuts = registerVoiceShortcuts(pi, {
		getCachedConfig,
		getEffectiveConfig,
		setContext,
		lazyRuntime,
		lanProxy,
	});
	registerVoiceCommands(pi, {
		getCachedConfig,
		refreshGlobalConfig,
		getEffectiveConfig,
		saveGlobalConfig,
		setContext,
		lazyRuntime,
		lanProxy,
	});

	// Lightweight context filter (always active for historical & live sessions)
	pi.on("context", async (event) => ({
		messages: filterVoiceContextMessages(event.messages),
	}));

	// Session lifecycle
	pi.on("session_start", async (event, ctx) => {
		currentContext = ctx;
		refreshGlobalConfig();
		shortcuts.attach(ctx);
		await lanProxy.stop(ctx);
		const loaded = lazyRuntime.current();
		if (!loaded) return;
		await loaded.handlePiEvent("session_start", event, ctx);
	});

	pi.on("session_shutdown", async (event, ctx) => {
		currentContext = ctx;
		unregisterHandoff();
		shortcuts.dispose();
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
		lanProxy.forwardPiEvent(eventName, event, ctx);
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
