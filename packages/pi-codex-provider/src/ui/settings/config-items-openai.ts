import {
	type ProviderConfig,
	type ResponsesVerbosityScope,
	DEFAULT_PROVIDER_CONFIG,
	FAST_MODE_FAMILIES,
	LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS,
	normalizeCodexVerbosity,
} from "../../adapter/activation/config.ts";
import {
	allModelsFastModeState,
	normalizeFastMode,
} from "../../adapter/activation/fast-mode.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	getModelScopeOverride,
	withModelScopeOverride,
} from "../../adapter/activation/model-scope.ts";
import { editorCommand } from "./config-editor.ts";
import {
	type ConfigSetting,
	projectCacheKeepalive,
	setting,
	toggle,
} from "./config-items-shared.ts";

export function buildOpenAISettings(
	config: ProviderConfig,
	model: ExtensionContext["model"],
): ConfigSetting[] {
	return [
		...(model?.api === "openai-responses"
			? [passthroughSetting(config, model)]
			: []),
		toggle(
			"statusLine",
			"Provider status line",
			config.ui.statusLine,
			(statusLine, current) => ({ ...current, ui: { statusLine } }),
			"Show Codex provider and usage status in Pi.",
		),
		toggle(
			"daybreak",
			"Daybreak",
			config.openai.daybreak,
			(enabled, current) => ({
				...current,
				openai: { ...current.openai, daybreak: enabled },
			}),
			"Use your Codex account's Daybreak access without changing the model. Requests stop if your account does not confirm Daybreak support.",
		),
		setting(
			{
				id: "fast-all",
				label: "All models Fast Mode",
				currentValue: allModelsFastModeState(config.openai.fast),
				values: ["off", "on", "ultrafast"],
				description:
					"Set speed for every model, then override families individually. Ultrafast requires account access. Unpublished prices use base estimates.",
			},
			(value, current) => ({
				...current,
				openai: {
					...current.openai,
					fast: normalizeFastMode(
						value === "ultrafast" ? value : value === "on",
					),
				},
			}),
		),
		...FAST_MODE_FAMILIES.map((family) =>
			setting(
				{
					id: `fast-${family}`,
					label: `${family[0]!.toUpperCase()}${family.slice(1)} Fast Mode`,
					currentValue:
						config.openai.fast[family] === "ultrafast"
							? "ultrafast"
							: config.openai.fast[family]
								? "on"
								: "off",
					values: ["off", "on", "ultrafast"],
					description:
						"Request priority (on) or ultrafast across versions. Requires account access. Unpublished ultrafast prices use base estimates.",
				},
				(value, current) => ({
					...current,
					openai: {
						...current.openai,
						fast: {
							...current.openai.fast,
							[family]: value === "ultrafast" ? value : value === "on",
						},
					},
				}),
			),
		),
		{
			item: {
				id: "lunaCacheKeepaliveMinutes",
				description:
					"Send idle requests for up to this long to try to keep the prompt cached. Applies to all Luna versions. Uses quota; Off sends no requests.",
				label: "Luna keepalive duration (global)",
				currentValue:
					config.openai.lunaCacheKeepaliveMinutes === 0
						? "off"
						: `${config.openai.lunaCacheKeepaliveMinutes} mins`,
				values: LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS.map((minutes) =>
					minutes === 0 ? "off" : `${minutes} mins`,
				),
			},
			action: "global-luna-cache-keepalive",
		},
		{
			item: {
				id: "lunaCacheKeepaliveIntervalMinutes",
				label: "Luna keepalive request interval (global)",
				description:
					"Time between idle requests when keepalive is enabled. Cache retention is not guaranteed.",
				currentValue: `${config.openai.lunaCacheKeepaliveIntervalMinutes} mins`,
				values: ["2.5 mins", "4.5 mins"],
			},
			action: "global-luna-cache-keepalive-interval",
		},
		projectCacheKeepalive(
			"cacheKeepalive",
			"Astra/Sol/Terra keepalive request interval (this project)",
			config.openai.cacheKeepalive,
			config.openai.cacheKeepaliveIntervalMinutes,
		),
		setting(
			{
				id: "verbosity",
				description:
					"Set the model's preferred answer detail. This does not change its reasoning effort.",
				label: "Verbosity",
				currentValue: config.openai.verbosity,
				values: ["low", "medium", "high"],
			},
			(value, current) => ({
				...current,
				openai: {
					...current.openai,
					verbosity:
						normalizeCodexVerbosity(value) ??
						DEFAULT_PROVIDER_CONFIG.openai.verbosity,
				},
			}),
		),
		setting(
			{
				id: "verbosityScope",
				label: "Verbosity outside Codex",
				currentValue: VERBOSITY_SCOPE_LABELS[config.openai.verbosityScope],
				values: Object.values(VERBOSITY_SCOPE_LABELS),
				description:
					"Choose which non-Codex OpenAI Responses models also receive your Verbosity setting. Per-model rules take precedence.",
			},
			(value, current) => ({
				...current,
				openai: {
					...current.openai,
					verbosityScope:
						parseVerbosityScopeLabel(value) ??
						DEFAULT_PROVIDER_CONFIG.openai.verbosityScope,
				},
			}),
		),
		toggle(
			"proxyResponsesLite",
			"Responses Lite (custom routes)",
			config.openai.proxyResponsesLite,
			(enabled, current) => ({
				...current,
				openai: { ...current.openai, proxyResponsesLite: enabled },
			}),
			"Use OpenAI's lighter Responses request format on custom endpoints with Codex features enabled. Turn on only if your proxy supports it.",
		),
		setting(
			{
				id: "cacheDiagnostics",
				description:
					"Show compact cache status, with optional request, transport and timing logs.",
				label: "Codex diagnostics",
				currentValue: formatCacheDiagnostics(config.openai.cacheDiagnostics),
				values: ["Off", "Status", "Status + log"],
			},
			(value, current) => ({
				...current,
				openai: {
					...current.openai,
					cacheDiagnostics: parseCacheDiagnostics(value),
				},
			}),
		),
		{
			item: {
				id: "editConfig",
				label: "Edit config",
				description: "Open this scope's provider settings in your editor.",
				currentValue: editorCommand() ? "Open" : "Set $EDITOR",
				values: editorCommand() ? ["Open"] : [],
			},
			action: "edit-config",
		},
	];
}

const VERBOSITY_SCOPE_LABELS: Record<ResponsesVerbosityScope, string> = {
	automatic: "Preferred GPT models",
	all: "All Responses models",
	selected: "Selected models only",
};

function parseVerbosityScopeLabel(
	value: string,
): ResponsesVerbosityScope | undefined {
	if (value === VERBOSITY_SCOPE_LABELS.all) return "all";
	if (value === VERBOSITY_SCOPE_LABELS.selected) return "selected";
	if (value === VERBOSITY_SCOPE_LABELS.automatic) return "automatic";
	return undefined;
}

function passthroughSetting(
	config: ProviderConfig,
	model: NonNullable<ExtensionContext["model"]>,
): ConfigSetting {
	return toggle(
		"responsesPassthrough",
		"Codex features (this model)",
		getModelScopeOverride(config.scope.modelOverrides, model) === true,
		(enabled, current) => ({
			...current,
			scope: {
				modelOverrides: withModelScopeOverride(
					current.scope.modelOverrides,
					model,
					enabled,
				),
			},
		}),
		`Allow Codex features such as encrypted compaction for ${model.provider}/${model.id}. Enable only if this endpoint supports them.`,
	);
}

function formatCacheDiagnostics(
	mode: ProviderConfig["openai"]["cacheDiagnostics"],
): string {
	if (mode === "status-and-log") return "Status + log";
	if (mode === "status") return "Status";
	return "Off";
}

function parseCacheDiagnostics(
	value: string,
): ProviderConfig["openai"]["cacheDiagnostics"] {
	if (value === "Status + log") return "status-and-log";
	if (value === "Status") return "status";
	return "off";
}
