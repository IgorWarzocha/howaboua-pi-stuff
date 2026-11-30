import type { ModelScopeOverrides } from "./model-scope.ts";

export type CodexVerbosity = "low" | "medium" | "high";
export const RESPONSES_VERBOSITY_SCOPES = [
	"automatic",
	"all",
	"selected",
] as const;
export type ResponsesVerbosityScope =
	(typeof RESPONSES_VERBOSITY_SCOPES)[number];
export const FAST_MODE_FAMILIES = ["astra", "sol", "terra", "luna"] as const;
export type FastModeFamily = (typeof FAST_MODE_FAMILIES)[number];
export type FastModeConfig = Record<
	FastModeFamily | "other",
	boolean | "ultrafast"
>;
export type CacheDiagnosticsMode = "off" | "status" | "status-and-log";
export type LunaCacheKeepaliveMinutes = 0 | 5 | 10 | 15;
export type LunaCacheKeepaliveIntervalMinutes = 2.5 | 4.5;
export type CacheKeepaliveIntervalMinutes = 25 | 55;
export type CompactionMethod = "pi" | "v2" | "both";
export type V2UserMessageRetention = 16 | 32 | 64;

export const V2_USER_MESSAGE_RETENTION_OPTIONS: readonly V2UserMessageRetention[] =
	[16, 32, 64];
export const LUNA_CACHE_KEEPALIVE_MINUTES_OPTIONS: readonly LunaCacheKeepaliveMinutes[] =
	[0, 5, 10, 15];

export interface ProviderConfig {
	scope: {
		modelOverrides: ModelScopeOverrides;
	};
	ui: { statusLine: boolean };
	compaction: {
		method: CompactionMethod;
		v2UserMessageRetention: V2UserMessageRetention;
	};
	openai: {
		fast: FastModeConfig;
		daybreak: boolean;
		verbosity: CodexVerbosity;
		verbosityScope: ResponsesVerbosityScope;
		lunaCacheKeepaliveMinutes: LunaCacheKeepaliveMinutes;
		lunaCacheKeepaliveIntervalMinutes: LunaCacheKeepaliveIntervalMinutes;
		cacheKeepalive: boolean;
		cacheKeepaliveIntervalMinutes: CacheKeepaliveIntervalMinutes;
		proxyResponsesLite: boolean;
		cacheDiagnostics: CacheDiagnosticsMode;
	};
}

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
	scope: { modelOverrides: {} },
	ui: { statusLine: true },
	compaction: { method: "pi", v2UserMessageRetention: 64 },
	openai: {
		fast: { astra: false, sol: false, terra: false, luna: false, other: false },
		daybreak: false,
		verbosity: "low",
		verbosityScope: "automatic",
		lunaCacheKeepaliveMinutes: 0,
		lunaCacheKeepaliveIntervalMinutes: 2.5,
		cacheKeepalive: false,
		cacheKeepaliveIntervalMinutes: 25,
		proxyResponsesLite: false,
		cacheDiagnostics: "off",
	},
};
