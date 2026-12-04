import {
	CONFIG_DIR_NAME,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { normalizeVoiceProvider } from "./config/schema.ts";
import { hasProjectVoiceOverride } from "./config/store.ts";
import type {
	UnifiedLanControllerHandle,
	UnifiedLanStatus,
} from "./lan/bridge.ts";
import { handleServerSubcommand } from "./lan/commands.ts";
import type { LazyVoiceRuntime } from "./lazy-runtime.ts";
import {
	type VoiceConfig,
	VOICE_PROVIDER_LABELS,
	VOICE_PROVIDERS,
} from "./types.ts";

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

function formatUnloadedStatus(
	config: VoiceConfig,
	lanStatus: UnifiedLanStatus,
): string {
	const providerLabel = VOICE_PROVIDER_LABELS[config.provider];
	const lanLabel = lanStatus.running
		? ` · LAN ${lanStatus.urls.join(", ")}`
		: "";
	return `Voice (${providerLabel}): idle${lanLabel} · /live-voice local, /live-voice dictate, /live-voice server, or /live-voice provider [openai|grok|gemini]`;
}

interface VoiceCommandDeps {
	getCachedConfig(): VoiceConfig;
	refreshGlobalConfig(): VoiceConfig;
	getEffectiveConfig(ctx: ExtensionContext): VoiceConfig;
	saveGlobalConfig(
		config: VoiceConfig,
	): { ok: true } | { ok: false; error: string };
	setContext(ctx: ExtensionContext): void;
	lazyRuntime: Pick<
		LazyVoiceRuntime,
		"current" | "getRuntime" | "switchProvider"
	>;
	lanProxy: UnifiedLanControllerHandle;
}

export function registerVoiceCommands(
	pi: ExtensionAPI,
	{
		getCachedConfig,
		refreshGlobalConfig,
		getEffectiveConfig,
		saveGlobalConfig,
		setContext,
		lazyRuntime,
		lanProxy,
	}: VoiceCommandDeps,
) {
	pi.registerCommand("live-voice", {
		description: "Control realtime voice, dictation, and LAN browser remote",
		getArgumentCompletions: (prefix) => {
			const normalized = prefix.trim().toLowerCase();
			return COMMAND_COMPLETIONS.filter((item) =>
				item.startsWith(normalized),
			).map((value) => ({ label: value, value }));
		},
		handler: async (args, ctx) => {
			setContext(ctx);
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
					getConfig: getCachedConfig,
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
							`Active voice provider: ${effectiveConfig.provider}. Use /live-voice provider [${VOICE_PROVIDERS.join("|")}].`,
							"info",
						);
						return;
					}
					const nextProvider = normalizeVoiceProvider(rest[0]?.toLowerCase());
					if (!nextProvider || rest.length > 1) {
						ctx.ui.notify(
							"Usage: /live-voice provider [openai|grok|gemini]",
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
						"Usage: /live-voice [provider|local|dictate|cancel|mute|stop|setup|create|server]",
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
							"Usage: /live-voice [provider|local|dictate|cancel|mute|stop|setup|create|server]",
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
}
