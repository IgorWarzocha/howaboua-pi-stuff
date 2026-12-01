import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import {
	FAST_MODE_FAMILIES,
	type ProviderConfig,
} from "../../adapter/activation/config.ts";
import {
	getProjectProviderConfigPath,
	getProviderConfigPath,
	hasFolderProviderConfig,
	readEffectiveProviderConfig,
	readLayeredProviderConfig,
	setGlobalCodexLunaCacheKeepalive,
	setProjectCodexCacheKeepalive,
	writeProviderConfigPatch,
	type ProviderConfigScope,
} from "../../adapter/activation/config-store.ts";
import { isObject } from "../../adapter/activation/config-values.ts";
import { allModelsFastModeState } from "../../adapter/activation/fast-mode.ts";
import { isStandardCodexSubscriptionModel } from "../../adapter/model-identity.ts";
import { NONSTANDARD_CODEX_USAGE_WARNING } from "../../codex-usage/format.ts";
import {
	captureSpendReport,
	startUsageAnalysis,
} from "../../codex-usage/report.ts";
import { COMPACTION_METHOD_LABELS } from "./config-items-context.ts";
import { openProviderSettingsScreen } from "./screen.ts";
import { parseSettingsTab, SETTINGS_TABS, type SettingsTab } from "./tabs.ts";

export function registerCodexProviderCommand(
	pi: ExtensionAPI,
	dependencies: {
		getConfig: () => ProviderConfig;
		applyConfig: (config: ProviderConfig, ctx: ExtensionContext) => void;
	},
): void {
	let pendingApplication: object | undefined;
	const cancelPendingApplication = () => {
		pendingApplication = undefined;
	};
	pi.on("session_start", cancelPendingApplication);
	pi.on("session_shutdown", cancelPendingApplication);

	function applySavedConfig(ctx: ExtensionContext): void {
		pendingApplication = undefined;
		try {
			dependencies.applyConfig(
				readEffectiveProviderConfig(configLocation(ctx)),
				ctx,
			);
		} catch (error) {
			reportApplicationError(ctx, error);
		}
	}

	function applyEffectiveConfig(ctx: ExtensionCommandContext): void {
		if (pendingApplication) return;
		if (ctx.isIdle()) {
			applySavedConfig(ctx);
			return;
		}
		const pending = (pendingApplication = {});
		ctx.ui.notify(
			"Settings saved; changes will apply when the current run settles.",
			"info",
		);
		void (async () => {
			try {
				do {
					await ctx.waitForIdle();
					if (pendingApplication !== pending) return;
				} while (!ctx.isIdle());
				applySavedConfig(ctx);
			} catch (error) {
				if (pendingApplication !== pending) return;
				pendingApplication = undefined;
				reportApplicationError(ctx, error);
			}
		})();
	}

	async function openSettings(
		ctx: ExtensionCommandContext,
		tab: SettingsTab,
	): Promise<void> {
		if (!ctx.hasUI) {
			if (tab === "usage") await showUsageWithoutScreen(ctx);
			else
				ctx.ui.notify(formatProviderSettings(dependencies.getConfig()), "info");
			return;
		}
		let scope: ProviderConfigScope = hasFolderProviderConfig(
			ctx.cwd,
			ctx.isProjectTrusted(),
		)
			? "folder"
			: "global";
		const path = () =>
			scope === "folder"
				? getProjectProviderConfigPath(ctx.cwd)
				: getProviderConfigPath();
		const readSelectedConfig = () => {
			const location = configLocation(ctx);
			const effective = readLayeredProviderConfig(location);
			if (scope === "folder") return effective;
			const global = readLayeredProviderConfig({
				...location,
				projectTrusted: false,
			});
			global.openai.cacheKeepalive = effective.openai.cacheKeepalive;
			global.openai.cacheKeepaliveIntervalMinutes =
				effective.openai.cacheKeepaliveIntervalMinutes;
			return global;
		};
		function finishSave(
			result: { ok: true } | { ok: false; error: string },
		): ProviderConfig | undefined {
			if (!result.ok) {
				ctx.ui.notify(
					`Failed to save Codex provider settings: ${result.error}`,
					"error",
				);
				return undefined;
			}
			applyEffectiveConfig(ctx);
			return readSelectedConfig();
		}
		await openProviderSettingsScreen(ctx, {
			setModel: (model) => pi.setModel(model),
			waitForIdle: async () => {
				do {
					await ctx.waitForIdle();
				} while (!ctx.isIdle());
			},
			initialConfig: readSelectedConfig(),
			initialTab: tab,
			onChange: (id, next, previous) => {
				// The draft contains inherited values; only pin the edited fields.
				const patch =
					id === "fast-all"
						? { openai: { fast: next.openai.fast } }
						: changedSettings(next, previous);
				return finishSave(
					writeProviderConfigPatch(configLocation(ctx), scope, patch),
				);
			},
			onGlobalLunaCacheKeepalive: (change) =>
				finishSave(setGlobalCodexLunaCacheKeepalive(change)),
			onProjectCacheKeepalive: (enabled, interval) =>
				finishSave(
					setProjectCodexCacheKeepalive(
						ctx.cwd,
						ctx.isProjectTrusted(),
						enabled,
						interval,
					),
				),
			configScope: {
				current: () => scope,
				canUseFolder: ctx.isProjectTrusted(),
				path,
				set: (next) => {
					if (next === "folder" && !ctx.isProjectTrusted()) return undefined;
					scope = next;
					return readSelectedConfig();
				},
				prepareEditor: () => {
					if (scope === "folder" && !ctx.isProjectTrusted())
						return {
							ok: false,
							error: "Trust this folder before editing project settings",
						};
					if (existsSync(path())) return { ok: true };
					return writeProviderConfigPatch(configLocation(ctx), scope, {});
				},
				reloadAfterEdit: () => {
					applyEffectiveConfig(ctx);
					return readSelectedConfig();
				},
			},
		});
	}

	pi.registerCommand("codex-provider", {
		description: "Configure Codex provider settings",
		getArgumentCompletions: (prefix) =>
			[...SETTINGS_TABS.map(({ id }) => id), "usage analyse"]
				.filter((item) => item.startsWith(prefix.trim().toLowerCase()))
				.map((value) => ({ label: value, value })),
		handler: async (args, ctx) => {
			const arg = args.trim().toLowerCase();
			if (arg === "usage analyse") {
				await startUsageAnalysis(pi, ctx);
				return;
			}
			const tab = arg ? parseSettingsTab(arg) : "openai";
			if (tab) await openSettings(ctx, tab);
			else
				ctx.ui.notify(
					"Usage: /codex-provider [openai|context|usage [analyse]|about]",
					"warning",
				);
		},
	});
}

function configLocation(ctx: ExtensionContext) {
	return {
		cwd: ctx.cwd,
		projectTrusted: ctx.isProjectTrusted(),
		activatingModel: ctx.model,
	};
}

function reportApplicationError(ctx: ExtensionContext, error: unknown): void {
	ctx.ui.notify(
		`Could not apply saved settings: ${error instanceof Error ? error.message : String(error)}. Reload to retry.`,
		"error",
	);
}

function changedSettings(
	next: object,
	previous: object,
): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(next).flatMap(([key, value]: [string, unknown]) => {
			const before =
				Object.hasOwn(previous, key) && isObject(previous)
					? previous[key]
					: undefined;
			if (Object.is(value, before)) return [];
			if (!isObject(value) || !isObject(before)) return [[key, value]];
			const patch = changedSettings(value, before);
			return Object.keys(patch).length ? [[key, patch]] : [];
		}),
	);
}

async function showUsageWithoutScreen(
	ctx: ExtensionCommandContext,
): Promise<void> {
	const [{ fetchCodexUsage }, { formatCodexUsage }] = await Promise.all([
		import("../../codex-usage/client.ts"),
		import("../../codex-usage/format.ts"),
	]);
	let nonstandard =
		ctx.model?.api === "openai-codex-responses" &&
		!isStandardCodexSubscriptionModel(ctx.model);
	try {
		const usage = await fetchCodexUsage(ctx, (_key, custom) => {
			nonstandard = custom;
		});
		const lines = await captureSpendReport(usage, {
			sessionDir: ctx.sessionManager.getSessionDir(),
			signal: ctx.signal,
		});
		if (nonstandard && !lines.includes(NONSTANDARD_CODEX_USAGE_WARNING))
			lines.unshift(NONSTANDARD_CODEX_USAGE_WARNING, "");
		ctx.ui.notify([...lines, "", formatCodexUsage(usage)].join("\n"), "info");
	} catch (error) {
		ctx.ui.notify(
			[
				...(nonstandard ? [NONSTANDARD_CODEX_USAGE_WARNING] : []),
				error instanceof Error ? error.message : String(error),
			].join("\n"),
			"error",
		);
	}
}

function formatProviderSettings(config: ProviderConfig): string {
	const fast = [
		`all models ${allModelsFastModeState(config.openai.fast)}`,
		...FAST_MODE_FAMILIES.map(
			(family) =>
				`${family} ${config.openai.fast[family] === "ultrafast" ? "ultrafast" : config.openai.fast[family] ? "on" : "off"}`,
		),
	].join(", ");
	return `Codex provider: compaction ${COMPACTION_METHOD_LABELS[config.compaction.method]}, kept user messages ${config.compaction.v2UserMessageRetention}k, Luna keepalive ${config.openai.lunaCacheKeepaliveMinutes === 0 ? "off" : `${config.openai.lunaCacheKeepaliveMinutes} mins at ${config.openai.lunaCacheKeepaliveIntervalMinutes} mins intervals`}, Astra/Sol/Terra keepalive ${config.openai.cacheKeepalive ? `${config.openai.cacheKeepaliveIntervalMinutes} mins intervals` : "off"}, diagnostics ${config.openai.cacheDiagnostics}, Daybreak ${config.openai.daybreak ? "on" : "off"}, Fast Mode ${fast}, verbosity ${config.openai.verbosity}, Responses Lite (custom routes) ${config.openai.proxyResponsesLite ? "on" : "off"}, status line ${config.ui.statusLine ? "on" : "off"}`;
}
