import {
	DEFAULT_PROVIDER_CONFIG,
	normalizeCodexVerbosity,
	normalizeResponsesVerbosityScope,
	normalizeV2UserMessageRetention,
	type ProviderConfig,
} from "./config.ts";
import { isObject } from "./config-values.ts";
import { migrateFlatModelScopeOverrides } from "./model-scope.ts";

type LegacyCompactionInheritance = ProviderConfig["compaction"] & {
	contextManagement?: unknown;
	hybridCompaction?: unknown;
	continuity?: unknown;
};

// Resolve old aliases field by field: toolkit-only saves can add nested
// settings to a legacy flat document without migrating its provider fields.
export function migrateLegacyProviderDocument(
	value: Record<string, unknown>,
	inherited: LegacyCompactionInheritance = DEFAULT_PROVIDER_CONFIG.compaction,
): Record<string, unknown> {
	const scope = isObject(value["scope"]) ? value["scope"] : {};
	const openai = isObject(value["openai"]) ? value["openai"] : {};
	const compaction = isObject(value["compaction"]) ? value["compaction"] : {};
	const ui = isObject(value["ui"]) ? value["ui"] : {};
	const old =
		value["settingsVersion"] === undefined || value["settingsVersion"] === 0;
	const flat = old ? value : {};
	const beta = old && isObject(value["beta"]) ? value["beta"] : {};
	const verbosity = normalizeCodexVerbosity(flat["verbosity"]);
	const retention = normalizeV2UserMessageRetention(
		beta["v2UserMessageRetention"],
	);
	const migratedScope = migrateLegacyScope(scope, flat);
	const verbosityScope = normalizeResponsesVerbosityScope(
		migratedScope["mode"],
	);
	return {
		scope: migratedScope,
		openai: {
			...("fast" in flat ? { fast: flat["fast"] } : {}),
			...(verbosity ? { verbosity } : {}),
			...(verbosityScope ? { verbosityScope } : {}),
			...openai,
			...(typeof openai["proxyResponsesLite"] !== "boolean" &&
			typeof beta["responsesLite"] === "boolean"
				? { proxyResponsesLite: beta["responsesLite"] }
				: {}),
		},
		compaction: {
			...(typeof flat["responsesCompaction"] === "boolean"
				? { method: flat["responsesCompaction"] ? "v2" : "pi" }
				: {}),
			...(old ? migrateCompactionOptions(compaction, inherited) : compaction),
			...(retention !== undefined &&
			compaction["v2UserMessageRetention"] === undefined
				? { v2UserMessageRetention: retention }
				: {}),
		},
		ui: {
			...(typeof flat["statusLine"] === "boolean"
				? { statusLine: flat["statusLine"] }
				: {}),
			...ui,
		},
	};
}

function migrateLegacyScope(
	scope: Record<string, unknown>,
	flat: Record<string, unknown>,
) {
	const allProviders = scope["allProviders"];
	const aliasedMode =
		allProviders === true || allProviders === "on"
			? "all"
			: allProviders === false ||
				  allProviders === "off" ||
				  allProviders === "extras"
				? "automatic"
				: typeof flat["useOnAllModels"] === "boolean"
					? flat["useOnAllModels"]
						? "all"
						: "automatic"
					: undefined;
	const rules = scope["modelOverrides"];
	return {
		...(aliasedMode ? { mode: aliasedMode } : {}),
		...(typeof flat["useAdapterProviders"] === "boolean"
			? {
					additionalProviders: flat["useAdapterProviders"]
						? (flat["adapterProviders"] ?? [])
						: [],
				}
			: {}),
		...scope,
		...(Array.isArray(rules)
			? { modelOverrides: migrateFlatModelScopeOverrides(rules) }
			: {}),
	};
}

function migrateCompactionOptions(
	value: Record<string, unknown>,
	inherited: LegacyCompactionInheritance,
): Record<string, unknown> {
	if (
		![
			"contextManagement",
			"hybridCompaction",
			"responsesCompaction",
			"portableSummary",
		].some((key) => key in value)
	)
		return value;
	const inheritedNotes =
		inherited.continuity !== undefined
			? inherited.continuity === "notes" ||
				inherited.continuity === "notes-and-compaction"
			: inherited.contextManagement === "local" ||
				inherited.contextManagement === "tree" ||
				inherited.contextManagement === "remote";
	const mode = value["contextManagement"];
	const notes =
		mode === "off"
			? false
			: mode === "local" || mode === "tree" || mode === "remote"
				? true
				: inheritedNotes;
	const hybrid =
		typeof value["hybridCompaction"] === "boolean"
			? value["hybridCompaction"]
			: inherited.continuity !== undefined
				? inherited.continuity === "notes-and-compaction"
				: inherited.hybridCompaction === true;
	const { responsesCompaction, portableSummary, ...rest } = value;
	const native =
		typeof responsesCompaction === "boolean"
			? responsesCompaction
			: !inheritedNotes && inherited.method !== "pi";
	const portable =
		typeof portableSummary === "boolean"
			? portableSummary
			: inherited.method === "both";
	const overridesMethod = notes
		? typeof value["hybridCompaction"] === "boolean" ||
			(hybrid && typeof portableSummary === "boolean")
		: typeof responsesCompaction === "boolean" ||
			typeof portableSummary === "boolean";
	return {
		...(overridesMethod
			? {
					method: (notes ? hybrid : native) ? (portable ? "both" : "v2") : "pi",
				}
			: {}),
		...rest,
	};
}
