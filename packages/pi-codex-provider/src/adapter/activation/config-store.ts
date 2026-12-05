import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { readCodexCacheEnvironment } from "./cache-environment.ts";
import {
	DEFAULT_PROVIDER_CONFIG,
	normalizeProviderConfig,
	type CacheKeepaliveIntervalMinutes,
	type LunaCacheKeepaliveIntervalMinutes,
	type LunaCacheKeepaliveMinutes,
	type ProviderConfig,
} from "./config.ts";
import {
	mergeConfigDocument,
	readConfigDocument,
	writeConfigDocumentAtomic,
} from "./config-document.ts";
import { migrateLegacyProviderDocument } from "./config-migration.ts";
import { isObject } from "./config-values.ts";
import { normalizeFastMode } from "./fast-mode.ts";
import {
	getModelScopeOverride,
	withModelScopeOverride,
} from "./model-scope.ts";

const PROVIDER_CONFIG_BASENAME = "pi-codex-provider.json";
const LEGACY_CONFIG_BASENAME = "pi-codex-conversion.json";

export interface EffectiveProviderConfigOptions {
	cwd: string;
	projectTrusted: boolean;
	globalConfigPath?: string | undefined;
	activatingModel?: { provider: string; id: string; api: string } | undefined;
	env?: NodeJS.ProcessEnv | undefined;
}

export type ProviderConfigScope = "global" | "folder";
export type LunaCacheKeepaliveChange =
	| { lunaCacheKeepaliveMinutes: LunaCacheKeepaliveMinutes }
	| { lunaCacheKeepaliveIntervalMinutes: LunaCacheKeepaliveIntervalMinutes };
type SaveResult = { ok: true } | { ok: false; error: string };
type Document = Record<string, unknown>;

export function getProviderConfigPath(agentDir = getAgentDir()): string {
	return join(agentDir, PROVIDER_CONFIG_BASENAME);
}

export function getProjectProviderConfigPath(cwd: string): string {
	return join(cwd, CONFIG_DIR_NAME, PROVIDER_CONFIG_BASENAME);
}

/** Read the old continuity policy before provider settings normalization drops it. */
export function readLegacyCodexNotesConfig(
	options: Pick<
		EffectiveProviderConfigOptions,
		"cwd" | "projectTrusted" | "globalConfigPath"
	>,
): { path: string; continuity: "notes" | "notes-and-compaction" } | undefined {
	const paths = [
		join(
			dirname(options.globalConfigPath ?? getProviderConfigPath()),
			LEGACY_CONFIG_BASENAME,
		),
	];
	if (options.projectTrusted)
		paths.push(join(options.cwd, CONFIG_DIR_NAME, LEGACY_CONFIG_BASENAME));
	let selected: { path: string; continuity: unknown } | undefined;
	for (const path of paths) {
		const compaction = section(readLayer(path), "compaction");
		const mode = compaction["contextManagement"];
		const modeOverride =
			mode === "off" ||
			mode === "local" ||
			mode === "tree" ||
			mode === "remote";
		const inheritedNotes =
			selected?.continuity === "notes" ||
			selected?.continuity === "notes-and-compaction";
		const notes = modeOverride ? mode !== "off" : inheritedNotes;
		const hybridOption = compaction["hybridCompaction"];
		const hybrid =
			typeof hybridOption === "boolean"
				? hybridOption
				: selected?.continuity === "notes-and-compaction";
		if (modeOverride || (notes && typeof hybridOption === "boolean")) {
			selected = {
				path,
				continuity: notes
					? hybrid
						? "notes-and-compaction"
						: "notes"
					: "compaction",
			};
		}
		if ("continuity" in compaction)
			selected = { path, continuity: compaction["continuity"] };
	}
	if (
		selected?.continuity === "notes" ||
		selected?.continuity === "notes-and-compaction"
	)
		return { path: selected.path, continuity: selected.continuity };
	return undefined;
}

function readLayer(path: string): Document {
	try {
		return readConfigDocument(path);
	} catch (error) {
		console.warn(
			`[pi-codex-provider] Failed to read settings at ${path}: ${errorText(error)}`,
		);
		return {};
	}
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function section(document: Document, key: string): Document {
	const value = document[key];
	return isObject(value) ? value : {};
}

function scopedLayer(document: Document, scope: ProviderConfigScope): Document {
	const openai = { ...section(document, "openai") };
	if (scope === "global") {
		delete openai["cacheKeepalive"];
		delete openai["cacheKeepaliveIntervalMinutes"];
	} else {
		delete openai["lunaCacheKeepaliveMinutes"];
		delete openai["lunaCacheKeepaliveIntervalMinutes"];
	}
	// Old scalar Fast Mode applies to every family, even when a new sparse
	// layer overrides only one family.
	if (typeof openai["fast"] === "boolean" || openai["fast"] === "ultrafast")
		openai["fast"] = normalizeFastMode(openai["fast"]);
	return { ...document, openai };
}

export function readLayeredProviderConfig(
	options: Omit<EffectiveProviderConfigOptions, "env">,
): ProviderConfig {
	const globalPath = options.globalConfigPath ?? getProviderConfigPath();
	const rawLegacyGlobal = readLayer(
		join(dirname(globalPath), LEGACY_CONFIG_BASENAME),
	);
	const legacyGlobal = scopedLayer(
		migrateLegacyProviderDocument(rawLegacyGlobal),
		"global",
	);
	let combined = mergeConfigDocument(
		legacyGlobal,
		scopedLayer(readLayer(globalPath), "global"),
	);
	let legacyScope = section(legacyGlobal, "scope");
	if (options.projectTrusted) {
		const legacyProject = scopedLayer(
			migrateLegacyProviderDocument(
				readLayer(join(options.cwd, CONFIG_DIR_NAME, LEGACY_CONFIG_BASENAME)),
				{
					...normalizeProviderConfig(legacyGlobal).compaction,
					...section(rawLegacyGlobal, "compaction"),
				},
			),
			"folder",
		);
		legacyScope = mergeConfigDocument(
			legacyScope,
			section(legacyProject, "scope"),
		);
		combined = mergeConfigDocument(
			mergeConfigDocument(combined, legacyProject),
			scopedLayer(
				readLayer(getProjectProviderConfigPath(options.cwd)),
				"folder",
			),
		);
	}
	const config = normalizeProviderConfig(combined);
	const model = options.activatingModel;
	const providers = legacyScope["additionalProviders"];
	// An old explicit provider list predates per-model rules. Resolve it only
	// for a Responses model without an existing rule, and never write the old file.
	if (
		model?.api.toLowerCase().includes("responses") &&
		legacyScope["mode"] !== "selected" &&
		getModelScopeOverride(config.scope.modelOverrides, model) === undefined &&
		Array.isArray(providers) &&
		providers.some(
			(provider) =>
				typeof provider === "string" &&
				provider.trim().toLowerCase() === model.provider.trim().toLowerCase(),
		)
	)
		config.scope.modelOverrides = withModelScopeOverride(
			config.scope.modelOverrides,
			model,
			true,
		);
	return config;
}

export function readEffectiveProviderConfig(
	options: EffectiveProviderConfigOptions,
): ProviderConfig {
	const config = readLayeredProviderConfig(options);
	const env = options.env ?? process.env;
	const fast = env["PI_CODEX_FAST"]?.trim().toLowerCase();
	if (fast === "ultrafast") config.openai.fast = normalizeFastMode(fast);
	else if (fast === "1" || fast === "true")
		config.openai.fast = normalizeFastMode(true);
	else if (fast === "0" || fast === "false")
		config.openai.fast = normalizeFastMode(false);
	config.openai.cacheDiagnostics =
		readCodexCacheEnvironment(env).diagnostics ??
		config.openai.cacheDiagnostics;
	return config;
}

export function hasFolderProviderConfig(
	cwd: string,
	projectTrusted: boolean,
): boolean {
	if (!projectTrusted) return false;
	const hasSettings = (document: Document) =>
		Object.keys(DEFAULT_PROVIDER_CONFIG.openai).some(
			(key) =>
				key !== "cacheKeepalive" &&
				key !== "cacheKeepaliveIntervalMinutes" &&
				key in section(document, "openai"),
		) ||
		Object.keys(DEFAULT_PROVIDER_CONFIG.compaction).some(
			(key) => key in section(document, "compaction"),
		) ||
		"statusLine" in section(document, "ui") ||
		["modelOverrides", "additionalProviders"].some(
			(key) => key in section(document, "scope"),
		);
	return (
		hasSettings(
			scopedLayer(readLayer(getProjectProviderConfigPath(cwd)), "folder"),
		) ||
		hasSettings(
			scopedLayer(
				migrateLegacyProviderDocument(
					readLayer(join(cwd, CONFIG_DIR_NAME, LEGACY_CONFIG_BASENAME)),
				),
				"folder",
			),
		)
	);
}

export function writeProviderConfigPatch(
	options: Pick<
		EffectiveProviderConfigOptions,
		"cwd" | "projectTrusted" | "globalConfigPath"
	>,
	scope: ProviderConfigScope,
	patch: Document,
): SaveResult {
	if (scope === "folder" && !options.projectTrusted)
		return {
			ok: false,
			error: "Trust this folder before changing project settings",
		};
	const path =
		scope === "folder"
			? getProjectProviderConfigPath(options.cwd)
			: (options.globalConfigPath ?? getProviderConfigPath());
	try {
		const existing = readConfigDocument(path);
		const layer = scopedLayer(patch, scope);
		if (Object.keys(section(layer, "openai")).length === 0)
			delete layer["openai"];
		// Expand an existing scalar only when writing an individual family.
		const openai = section(existing, "openai");
		const fast = openai["fast"];
		const base =
			isObject(section(layer, "openai")["fast"]) &&
			(typeof fast === "boolean" || fast === "ultrafast")
				? { ...existing, openai: { ...openai, fast: normalizeFastMode(fast) } }
				: existing;
		if (Object.keys(layer).length || !existsSync(path))
			writeConfigDocumentAtomic(path, mergeConfigDocument(base, layer));
		return { ok: true };
	} catch (error) {
		return { ok: false, error: errorText(error) };
	}
}

export function setProjectCodexCacheKeepalive(
	cwd: string,
	projectTrusted: boolean,
	enabled: boolean,
	intervalMinutes: CacheKeepaliveIntervalMinutes,
): SaveResult {
	// False must mask an inherited legacy opt-in.
	return writeProviderConfigPatch({ cwd, projectTrusted }, "folder", {
		openai: {
			cacheKeepalive: enabled,
			cacheKeepaliveIntervalMinutes: intervalMinutes,
		},
	});
}

export function setGlobalCodexLunaCacheKeepalive(
	change: LunaCacheKeepaliveChange,
): SaveResult {
	return writeProviderConfigPatch(
		{ cwd: "", projectTrusted: false },
		"global",
		{ openai: change },
	);
}
