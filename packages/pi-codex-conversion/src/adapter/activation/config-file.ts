import { existsSync, lstatSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
	assertConfigDocument,
	assertWritableConfig,
	isRecord,
	mergeConfigDocument,
	SETTINGS_VERSION,
	writeConfigDocumentAtomic,
} from "./config-document.ts";
import {
	migrateToolkitSettings,
	projectToolkitSettings,
	readToolkitScope,
	TOOLKIT_SCOPE_KEY,
	TOOLKIT_STATUS_LINE_KEY,
} from "./config-migration.ts";
import {
	normalizeCodexConversionConfig,
	type CodexConversionConfig,
} from "./config.ts";

export function readConfigDocument(
	configPath: string,
	scope: "global" | "trusted project",
	strict = false,
): unknown | undefined {
	if (!existsSync(configPath)) return undefined;
	try {
		const document: unknown = JSON.parse(readFileSync(configPath, "utf-8"));
		if (strict && !isRecord(document))
			throw new Error("Expected a JSON object");
		return document;
	} catch (error) {
		if (strict)
			throw new Error(
				`Cannot read ${scope} settings at ${configPath}. Correct the JSON or file permissions, then reload settings.`,
				{ cause: error },
			);
		const message = error instanceof Error ? error.message : String(error);
		console.warn(
			`[pi-codex-conversion] Failed to read ${scope} config ${configPath}: ${message}`,
		);
		return undefined;
	}
}

export function readCodexConversionConfig(
	configPath: string,
	strict = false,
): CodexConversionConfig {
	const document = readConfigDocument(configPath, "global", strict);
	return normalizeCodexConversionConfig(
		isRecord(document)
			? projectToolkitSettings(migrateToolkitSettings(document))
			: undefined,
	);
}

export function writeCodexConversionConfig(
	config: CodexConversionConfig,
	configPath: string,
	folderScope = false,
	preserveProjectImageDescriptionFallback = false,
): { ok: true } | { ok: false; error: string } {
	try {
		const existing = readConfigDocument(
			configPath,
			folderScope ? "trusted project" : "global",
			true,
		);
		const document = isRecord(existing) ? migrateToolkitSettings(existing) : {};
		assertWritableConfig(document);
		const { scope, ui, tools, ...toolkit } =
			normalizeCodexConversionConfig(config);
		const { statusLine, ...display } = ui;
		const { imageDescriptionModel, ...toolFlags } = tools;
		const { viewImageFallback: _blockedFallback, ...editableToolFlags } =
			toolFlags;
		const updated = mergeConfigDocument(document, {
			...toolkit,
			tools: !folderScope
				? tools
				: preserveProjectImageDescriptionFallback
					? editableToolFlags
					: toolFlags,
			[TOOLKIT_SCOPE_KEY]: mergeConfigDocument(
				readToolkitScope(document),
				scope,
			),
			ui: { ...display, [TOOLKIT_STATUS_LINE_KEY]: statusLine },
		});
		// An unrelated edit must not activate Deno profiles in other projects.
		if (
			document["executionMode"] === "notebook" &&
			toolkit.executionMode === "ts" &&
			!toolkit.notebook.profile
		)
			updated["executionMode"] = "notebook";
		if (!config.notebook.profile && isRecord(updated["notebook"]))
			delete updated["notebook"]["profile"];
		if (
			!folderScope &&
			imageDescriptionModel === undefined &&
			isRecord(updated["tools"])
		)
			delete updated["tools"]["imageDescriptionModel"];
		// A provider may still need the original version to interpret its legacy values.
		if (existing === undefined) updated["settingsVersion"] = SETTINGS_VERSION;
		assertConfigDocument(updated);
		writeConfigDocumentAtomic(configPath, updated);
		return { ok: true };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.warn(
			`[pi-codex-conversion] Failed to write ${configPath}: ${message}`,
		);
		return { ok: false, error: message };
	}
}

export function persistConfigUpgrade(
	path: string,
	original: Record<string, unknown>,
	next: Record<string, unknown>,
): void {
	if (isDeepStrictEqual(original, next)) return;
	try {
		assertWritableConfig(original);
		assertConfigDocument(next);
		// Do not replace symlinks, or overwrite changes made since the read.
		if (
			!lstatSync(path).isFile() ||
			!isDeepStrictEqual(JSON.parse(readFileSync(path, "utf8")), original)
		)
			return;
		writeConfigDocumentAtomic(path, next);
	} catch (error) {
		console.warn(
			`[pi-codex-conversion] Could not upgrade settings at ${path}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

export const CODEX_CONVERSION_CONFIG_BASENAME = "pi-codex-conversion.json";
