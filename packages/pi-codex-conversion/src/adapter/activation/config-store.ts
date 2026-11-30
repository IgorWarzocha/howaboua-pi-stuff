import { rmSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import {
	assertWritableConfig,
	isRecord,
	mergeConfigDocument,
	writeConfigDocumentAtomic,
} from "./config-document.ts";
import {
	LEGACY_UI_KEYS,
	migrateToolkitSettings,
	projectToolkitSettings,
	readLegacyStatusLine,
	readLegacyToolkitScope,
	readToolkitScope,
	TOOLKIT_DISPLAY_KEYS,
	TOOLKIT_SCOPE_KEY,
	TOOLKIT_STATUS_LINE_KEY,
} from "./config-migration.ts";
import {
	normalizeCodexConversionConfig,
	normalizeProviderList,
	type CodexConversionConfig,
} from "./config.ts";
import {
	CODEX_CONVERSION_CONFIG_BASENAME,
	readConfigDocument,
	persistConfigUpgrade,
	readCodexConversionConfig as readFileConfig,
	writeCodexConversionConfig as writeFileConfig,
} from "./config-file.ts";
import {
	isResponsesModel,
	type ToolkitModelDescriptor,
} from "../prompt/model-support.ts";
import {
	getModelScopeOverride,
	withModelScopeOverride,
} from "./model-scope.ts";

export function readCodexConversionConfig(
	configPath = getCodexConversionConfigPath(),
): CodexConversionConfig {
	return readFileConfig(configPath);
}
export function writeCodexConversionConfig(
	config: CodexConversionConfig,
	configPath = getCodexConversionConfigPath(),
	folderScope = false,
	globalConfigPath?: string,
) {
	return writeFileConfig(
		config,
		configPath,
		folderScope,
		folderScope && isProjectImageDescriptionFallbackBlocked(globalConfigPath),
	);
}

export interface EffectiveCodexConversionConfigOptions {
	cwd: string;
	projectTrusted: boolean;
	globalConfigPath?: string | undefined;
	upgradeSettings?: boolean | undefined;
	activatingModel?: ToolkitModelDescriptor | undefined;
}

export type CodexConversionConfigScope = "global" | "folder";

export function getCodexConversionConfigPath(
	agentDir: string = getAgentDir(),
): string {
	return join(agentDir, CODEX_CONVERSION_CONFIG_BASENAME);
}

export function getProjectCodexConversionConfigPath(cwd: string): string {
	return join(cwd, CONFIG_DIR_NAME, CODEX_CONVERSION_CONFIG_BASENAME);
}

function imageDescriptionRequiresGlobalConsent(document: unknown): boolean {
	const tools = isRecord(document) ? document["tools"] : undefined;
	return (
		isRecord(tools) &&
		tools["imageDescriptionModel"] !== undefined &&
		tools["viewImageFallback"] !== true
	);
}

export function isProjectImageDescriptionFallbackBlocked(
	globalConfigPath = getCodexConversionConfigPath(),
): boolean {
	return imageDescriptionRequiresGlobalConsent(
		readConfigDocument(globalConfigPath, "global"),
	);
}

/** Read before normalization drops settings now owned by Notes. */
export function readLegacyCodexNotesConfig(
	options: EffectiveCodexConversionConfigOptions,
): { path: string; continuity: string } | undefined {
	const paths = [options.globalConfigPath ?? getCodexConversionConfigPath()];
	if (options.projectTrusted)
		paths.push(getProjectCodexConversionConfigPath(options.cwd));
	let selected: { path: string; continuity: unknown } | undefined;
	for (const [index, path] of paths.entries()) {
		const document = readConfigDocument(
			path,
			index === 0 ? "global" : "trusted project",
		);
		const compaction =
			isRecord(document) && isRecord(document["compaction"])
				? document["compaction"]
				: undefined;
		if (!compaction) continue;
		// Older releases translated these fields only in memory, not on disk.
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
		const hybrid =
			typeof compaction["hybridCompaction"] === "boolean"
				? compaction["hybridCompaction"]
				: selected?.continuity === "notes-and-compaction";
		if (
			modeOverride ||
			(notes && typeof compaction["hybridCompaction"] === "boolean")
		)
			selected = {
				path,
				continuity: notes
					? hybrid
						? "notes-and-compaction"
						: "notes"
					: "compaction",
			};
		// Explicit current fields override the legacy translation in the same scope.
		if ("continuity" in compaction)
			selected = { path, continuity: compaction["continuity"] };
	}
	return selected &&
		(selected.continuity === "notes" ||
			selected.continuity === "notes-and-compaction")
		? { path: selected.path, continuity: selected.continuity }
		: undefined;
}

function readProjectDocument(cwd: string): Record<string, unknown> | undefined {
	const document = readConfigDocument(
		getProjectCodexConversionConfigPath(cwd),
		"trusted project",
	);
	return isRecord(document) ? document : undefined;
}

export function hasFolderCodexConversionConfig(
	cwd: string,
	projectTrusted: boolean,
): boolean {
	if (!projectTrusted) return false;
	const project = readProjectDocument(cwd);
	if (!project) return false;
	const { ui, scope } = projectToolkitSettings(migrateToolkitSettings(project));
	return (
		(isRecord(scope) &&
			["mode", "modelOverrides", "additionalProviders"].some(
				(key) => key in scope,
			)) ||
		["executionMode", "applyPatchOnly", "viewImageOnly"].some(
			(key) => key in project,
		) ||
		(isRecord(ui) &&
			["statusLine", ...TOOLKIT_DISPLAY_KEYS].some((key) => key in ui)) ||
		["prompt", "tools", "notebook"].some((section) => {
			const value = project[section];
			return (
				isRecord(value) &&
				OWNED_SECTION_KEYS[section]?.some((key) => key in value)
			);
		}) ||
		(isRecord(project["beta"]) && "codeMode" in project["beta"])
	);
}

// All toolkit reads are layered and provider-independent.
export function readEffectiveCodexConversionConfig(
	options: EffectiveCodexConversionConfigOptions,
): CodexConversionConfig {
	const globalPath = options.globalConfigPath ?? getCodexConversionConfigPath();
	const document = readConfigDocument(globalPath, "global");
	const global = isRecord(document) ? migrateToolkitSettings(document) : {};
	const projectPath = options.projectTrusted
		? getProjectCodexConversionConfigPath(options.cwd)
		: undefined;
	const originalProject = projectPath
		? readProjectDocument(options.cwd)
		: undefined;
	const project = originalProject
		? migrateToolkitSettings(originalProject, global)
		: undefined;
	const projectSettings = project && projectToolkitSettings(project);
	const projectTools = projectSettings?.["tools"];
	if (projectSettings && isRecord(projectTools)) {
		// A project can keep its legacy enablement but cannot redirect uploads.
		const { imageDescriptionModel: _uploadDestination, ...tools } =
			projectTools;
		projectSettings["tools"] = tools;
	}
	const layered = projectSettings
		? mergeConfigDocument(projectToolkitSettings(global), projectSettings)
		: projectToolkitSettings(global);
	const config = normalizeCodexConversionConfig(layered);
	if (imageDescriptionRequiresGlobalConsent(global)) {
		// A saved destination is not consent to activate it in a project.
		config.tools.viewImageFallback = false;
	}
	const seed = legacyScopeSeed(
		config,
		options.activatingModel,
		global,
		project,
	);
	if (seed && options.activatingModel)
		config.scope.modelOverrides = withModelScopeOverride(
			config.scope.modelOverrides,
			options.activatingModel,
			true,
		);
	if (
		isRecord(document) &&
		(options.upgradeSettings || seed?.owner === "global")
	)
		persistConfigUpgrade(
			globalPath,
			document,
			seed?.owner === "global" ? seed.document : global,
		);
	if (
		projectPath &&
		originalProject &&
		project &&
		(options.upgradeSettings || seed?.owner === "folder")
	)
		persistConfigUpgrade(
			projectPath,
			originalProject,
			seed?.owner === "folder" ? seed.document : project,
		);
	return config;
}

function legacyScopeSeed(
	config: CodexConversionConfig,
	model: EffectiveCodexConversionConfigOptions["activatingModel"],
	global: Record<string, unknown>,
	project: Record<string, unknown> | undefined,
):
	| { owner: CodexConversionConfigScope; document: Record<string, unknown> }
	| undefined {
	if (
		!model ||
		!isResponsesModel(model) ||
		config.scope.mode === "selected" ||
		getModelScopeOverride(config.scope.modelOverrides, model) !== undefined
	)
		return undefined;
	// An explicit project list, even if empty, shadows the global list.
	const projectScope = project && readToolkitScope(project);
	const local =
		projectScope && Object.hasOwn(projectScope, "additionalProviders");
	const scope = local ? projectScope : readToolkitScope(global);
	if (
		!scope ||
		!normalizeProviderList(scope["additionalProviders"]).includes(
			model.provider.trim().toLowerCase(),
		)
	)
		return undefined;
	return {
		owner: local ? "folder" : "global",
		document: {
			...(local ? project : global),
			[TOOLKIT_SCOPE_KEY]: mergeConfigDocument(scope, {
				modelOverrides: withModelScopeOverride({}, model, true),
			}),
		},
	};
}

export function materializeFolderCodexConversionConfig(
	cwd: string,
	projectTrusted: boolean,
	globalConfigPath?: string | undefined,
): { ok: true; config: CodexConversionConfig } | { ok: false; error: string } {
	if (!projectTrusted)
		return {
			ok: false,
			error: "Trust this folder before enabling folder settings",
		};
	const config = readEffectiveCodexConversionConfig({
		cwd,
		projectTrusted,
		globalConfigPath,
	});
	const result = writeCodexConversionConfig(
		{ ...config, scope: { ...config.scope, modelOverrides: {} } },
		getProjectCodexConversionConfigPath(cwd),
		true,
		globalConfigPath,
	);
	return result.ok ? { ok: true, config } : result;
}

const OWNED_SECTION_KEYS: Record<string, readonly string[]> = {
	prompt: ["heavySystemPromptOverwrite", "currentTimeReminderMinutes"],
	tools: [
		"autoReasoning",
		"viewImageFallback",
		"customRustBinariesDir",
		"applyPatchOnly",
		"viewImageOnly",
	],
	notebook: [
		"maxHeapMiB",
		"plainCommandOutput",
		"profile",
		"journals",
		"checkpointCleanup",
	],
	ui: TOOLKIT_DISPLAY_KEYS,
	beta: ["codeMode"],
};

export function clearFolderCodexConversionConfig(
	cwd: string,
	projectTrusted: boolean,
): { ok: true } | { ok: false; error: string } {
	if (!projectTrusted)
		return {
			ok: false,
			error: "Trust this folder before changing folder settings",
		};
	const path = getProjectCodexConversionConfigPath(cwd);
	try {
		const project = readConfigDocument(path, "trusted project", true);
		if (!isRecord(project)) return { ok: true };
		assertWritableConfig(project);
		const inheritedLegacyStatus = readLegacyStatusLine(project) !== undefined;
		for (const key of [
			"executionMode",
			"applyPatchOnly",
			"viewImageOnly",
			...LEGACY_UI_KEYS,
		])
			delete project[key];
		for (const [section, keys] of Object.entries(OWNED_SECTION_KEYS)) {
			const value = project[section];
			if (!isRecord(value)) continue;
			for (const key of keys) delete value[key];
			if (!Object.keys(value).length) delete project[section];
		}
		const ui = project["ui"];
		if (inheritedLegacyStatus) {
			project["ui"] = {
				...(isRecord(ui) ? ui : {}),
				[TOOLKIT_STATUS_LINE_KEY]: null,
			};
		} else if (isRecord(ui)) {
			delete ui[TOOLKIT_STATUS_LINE_KEY];
			if (!Object.keys(ui).length) delete project["ui"];
		}
		const previousScope = project[TOOLKIT_SCOPE_KEY];
		const scope = isRecord(previousScope) ? previousScope : {};
		for (const key of ["mode", "modelOverrides", "additionalProviders"])
			delete scope[key];
		if (Object.keys(scope).length) project[TOOLKIT_SCOPE_KEY] = scope;
		else if (Object.keys(readLegacyToolkitScope(project)).length)
			project[TOOLKIT_SCOPE_KEY] = null;
		else delete project[TOOLKIT_SCOPE_KEY];
		if (Object.keys(project).every((key) => key === "settingsVersion"))
			rmSync(path, { force: true });
		else writeConfigDocumentAtomic(path, project);
		return { ok: true };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.warn(
			`[pi-codex-conversion] Failed to clear folder config ${path}: ${message}`,
		);
		return { ok: false, error: message };
	}
}
