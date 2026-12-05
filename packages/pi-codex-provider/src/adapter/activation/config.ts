import {
	DEFAULT_PROVIDER_CONFIG,
	LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS,
	RESPONSES_VERBOSITY_SCOPES,
	type CodexVerbosity,
	type ProviderConfig,
	type ResponsesVerbosityScope,
	type V2UserMessageRetention,
} from "./config-contract.ts";
import { isObject } from "./config-values.ts";
import { normalizeFastMode } from "./fast-mode.ts";
import { normalizeModelScopeOverrides } from "./model-scope.ts";

export * from "./config-contract.ts";
export { isObject } from "./config-values.ts";

export function normalizeCodexVerbosity(
	value: unknown,
): CodexVerbosity | undefined {
	if (typeof value !== "string") return undefined;
	const normalized = value.trim().toLowerCase();
	return normalized === "low" ||
		normalized === "medium" ||
		normalized === "high"
		? normalized
		: undefined;
}

export function normalizeV2UserMessageRetention(
	value: unknown,
): V2UserMessageRetention | undefined {
	return value === 16 || value === 32 || value === 64 ? value : undefined;
}

export function normalizeResponsesVerbosityScope(
	value: unknown,
): ResponsesVerbosityScope | undefined {
	return RESPONSES_VERBOSITY_SCOPES.find((scope) => scope === value);
}

export function normalizeProviderConfig(
	value: Record<string, unknown>,
): ProviderConfig {
	const scope = isObject(value["scope"]) ? value["scope"] : {};
	const ui = isObject(value["ui"]) ? value["ui"] : {};
	const compaction = isObject(value["compaction"]) ? value["compaction"] : {};
	const openai = isObject(value["openai"]) ? value["openai"] : {};
	const method = compaction["method"];
	const diagnostics = openai["cacheDiagnostics"];
	return {
		scope: {
			modelOverrides: normalizeModelScopeOverrides(scope["modelOverrides"]),
		},
		ui: { statusLine: ui["statusLine"] !== false },
		compaction: {
			method: method === "v2" || method === "both" ? method : "pi",
			v2UserMessageRetention:
				normalizeV2UserMessageRetention(compaction["v2UserMessageRetention"]) ??
				DEFAULT_PROVIDER_CONFIG.compaction.v2UserMessageRetention,
		},
		openai: {
			fast: normalizeFastMode(openai["fast"]),
			daybreak: openai["daybreak"] === true,
			verbosity:
				normalizeCodexVerbosity(openai["verbosity"]) ??
				DEFAULT_PROVIDER_CONFIG.openai.verbosity,
			verbosityScope:
				normalizeResponsesVerbosityScope(openai["verbosityScope"]) ??
				DEFAULT_PROVIDER_CONFIG.openai.verbosityScope,
			lunaCacheKeepaliveMinutes:
				LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS.find(
					(minutes) => minutes === openai["lunaCacheKeepaliveMinutes"],
				) ?? DEFAULT_PROVIDER_CONFIG.openai.lunaCacheKeepaliveMinutes,
			lunaCacheKeepaliveIntervalMinutes:
				openai["lunaCacheKeepaliveIntervalMinutes"] === 4.5 ? 4.5 : 2.5,
			cacheKeepalive: openai["cacheKeepalive"] === true,
			cacheKeepaliveIntervalMinutes:
				openai["cacheKeepaliveIntervalMinutes"] === 55 ? 55 : 25,
			proxyResponsesLite: openai["proxyResponsesLite"] === true,
			cacheDiagnostics:
				diagnostics === "status" || diagnostics === "status-and-log"
					? diagnostics
					: "off",
		},
	};
}
