import {
	type CodexConversionConfig,
	type ImageDescriptionModel,
	DEFAULT_CODEX_CONVERSION_CONFIG,
	MAX_NOTEBOOK_HEAP_MIB,
	MIN_NOTEBOOK_HEAP_MIB,
} from "./config-contract.ts";
import {
	isObject,
	normalizeToolDetailsMode,
	normalizeCustomRustBinariesDir,
} from "./config-normalizers.ts";
import {
	normalizeBoolean,
	normalizeIntegerInRange,
	normalizeNotebookProfile,
	normalizeString,
} from "./config-values.ts";
import { normalizeExecutionMode } from "./execution-mode.ts";
import {
	legacyAllProvidersMode,
	normalizeModelScopeMode,
	normalizeModelScopeOverrides,
} from "./model-scope.ts";

function normalizeImageDescriptionModel(
	value: unknown,
): ImageDescriptionModel | null | undefined {
	if (value === undefined) return undefined;
	if (!isObject(value)) return null;
	const provider = value["provider"];
	const model = value["model"];
	return typeof provider === "string" &&
		provider.trim() &&
		typeof model === "string" &&
		model.trim()
		? { provider: provider.trim(), model: model.trim() }
		: null;
}

export function normalizeCodexConversionConfig(
	value: unknown,
): CodexConversionConfig {
	if (!isObject(value)) return structuredClone(DEFAULT_CODEX_CONVERSION_CONFIG);
	const prompt = isObject(value["prompt"]) ? value["prompt"] : {};
	const scope = isObject(value["scope"]) ? value["scope"] : {};
	const tools = isObject(value["tools"]) ? value["tools"] : {};
	const ui = isObject(value["ui"]) ? value["ui"] : {};
	const notebook = isObject(value["notebook"]) ? value["notebook"] : {};
	const notebookProfile =
		value["executionMode"] === "notebook"
			? undefined
			: normalizeNotebookProfile(notebook["profile"]);
	const executionMode =
		normalizeExecutionMode(value["executionMode"]) ??
		DEFAULT_CODEX_CONVERSION_CONFIG.executionMode;
	return {
		executionMode,
		prompt: {
			currentTimeReminderMinutes:
				prompt["currentTimeReminderMinutes"] === 30 ||
				prompt["currentTimeReminderMinutes"] === 60
					? prompt["currentTimeReminderMinutes"]
					: 0,
			heavySystemPromptOverwrite:
				prompt["heavySystemPromptOverwrite"] === "gpt" ||
				prompt["heavySystemPromptOverwrite"] === true,
		},
		scope: {
			mode:
				normalizeModelScopeMode(scope["mode"]) ??
				legacyAllProvidersMode(scope["allProviders"]) ??
				DEFAULT_CODEX_CONVERSION_CONFIG.scope.mode,
			modelOverrides: normalizeModelScopeOverrides(scope["modelOverrides"]),
		},
		tools: {
			autoReasoning: normalizeBoolean(
				tools["autoReasoning"],
				DEFAULT_CODEX_CONVERSION_CONFIG.tools.autoReasoning,
			),
			customRustBinariesDir: normalizeCustomRustBinariesDir(
				tools["customRustBinariesDir"],
			),
			viewImageFallback: normalizeBoolean(
				tools["viewImageFallback"],
				DEFAULT_CODEX_CONVERSION_CONFIG.tools["viewImageFallback"],
			),
			imageDescriptionModel: normalizeImageDescriptionModel(
				tools["imageDescriptionModel"],
			),
		},
		ui: {
			statusLine: normalizeBoolean(
				ui["statusLine"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["statusLine"],
			),
			toolRenaming: normalizeBoolean(
				ui["toolRenaming"],
				normalizeBoolean(
					ui["toolRendering"],
					DEFAULT_CODEX_CONVERSION_CONFIG.ui["toolRenaming"],
				),
			),
			toolDetails:
				normalizeToolDetailsMode(ui["toolDetails"]) ??
				DEFAULT_CODEX_CONVERSION_CONFIG.ui.toolDetails,
			backgroundShellWidget: normalizeBoolean(
				ui["backgroundShellWidget"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["backgroundShellWidget"],
			),
			backgroundShellToggleShortcut: normalizeString(
				ui["backgroundShellToggleShortcut"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["backgroundShellToggleShortcut"],
			),
			backgroundShellPrevShortcut: normalizeString(
				ui["backgroundShellPrevShortcut"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["backgroundShellPrevShortcut"],
			),
			backgroundShellNextShortcut: normalizeString(
				ui["backgroundShellNextShortcut"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["backgroundShellNextShortcut"],
			),
			backgroundShellCloseShortcut: normalizeString(
				ui["backgroundShellCloseShortcut"],
				DEFAULT_CODEX_CONVERSION_CONFIG.ui["backgroundShellCloseShortcut"],
			),
		},
		notebook: {
			maxHeapMiB: normalizeIntegerInRange(
				notebook["maxHeapMiB"],
				DEFAULT_CODEX_CONVERSION_CONFIG.notebook.maxHeapMiB,
				MIN_NOTEBOOK_HEAP_MIB,
				MAX_NOTEBOOK_HEAP_MIB,
			),
			plainCommandOutput: normalizeBoolean(
				notebook["plainCommandOutput"],
				DEFAULT_CODEX_CONVERSION_CONFIG.notebook.plainCommandOutput,
			),
			...(notebookProfile ? { profile: notebookProfile } : {}),
		},
	};
}
