import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
	normalizeServerUrl,
	resolveCommsClientConnection,
} from "@howaboua/agent-comms-core/client-config";
import {
	COMMS_SETTINGS_FILE,
	isSettingsObject as object,
	readSettingsFile,
	settingsPath,
	writeSettingsFile as writeDocument,
} from "../settings-file.js";

const LEGACY_CONFIG_FILE = "pi-shepherdr.json";
export type BoardScope = "session" | "folder" | "global";
export type BoardMode = "off" | "on" | "server";
export interface BoardServerConfig {
	url: string;
	token?: string;
	boardId?: string;
}

function readDocument(path: string): Record<string, unknown> {
	const value = readSettingsFile(path) ?? {};
	if (value["board"] !== undefined && !object(value["board"]))
		throw new Error(`${path}: board must be an object`);
	return value;
}

function readMode(
	path: string,
	scope: "folder" | "global",
	document = readDocument(path),
): BoardMode | undefined {
	const board = object(document["board"]) ? document["board"] : {};
	const field = scope === "global" ? "enabledGlobally" : "enabled";
	const wrongField = scope === "global" ? "enabled" : "enabledGlobally";
	if (wrongField in board)
		throw new Error(`${path}: use board.${field} for ${scope} enablement`);
	const value = board[field];
	if (value !== undefined && typeof value !== "boolean")
		throw new Error(`${path}: board.${field} must be a boolean`);
	const mode = board["mode"];
	if (
		mode !== undefined &&
		mode !== "off" &&
		mode !== "on" &&
		mode !== "server"
	)
		throw new Error(`${path}: board.mode must be off, on or server`);
	if (mode !== undefined) return mode;
	return value === undefined ? undefined : value ? "on" : "off";
}

function readServer(
	path: string,
	document = readDocument(path),
): BoardServerConfig | undefined {
	const board = object(document["board"]) ? document["board"] : {};
	const server = board["server"];
	if (server === undefined) return undefined;
	if (!object(server) || typeof server["url"] !== "string" || !server["url"])
		throw new Error(`${path}: board.server.url must be a nonempty string`);
	const token = server["token"];
	if (token !== undefined && typeof token !== "string")
		throw new Error(`${path}: board.server.token must be a string`);
	const boardId = server["boardId"];
	if (boardId !== undefined && typeof boardId !== "string")
		throw new Error(`${path}: board.server.boardId must be a string`);
	return {
		url: normalizeServerUrl(server["url"]),
		...(token ? { token } : {}),
		...(boardId ? { boardId } : {}),
	};
}

function boardConfigPaths(folder: string, filename = COMMS_SETTINGS_FILE) {
	const global = settingsPath(getAgentDir(), filename);
	const local = settingsPath(resolve(folder, ".pi"), filename);
	return {
		global,
		// The global config is never also a folder config.
		folder: local === global ? undefined : local,
	};
}

export function migrateBoardSettings(folder: string, trusted: boolean): void {
	const paths = boardConfigPaths(folder);
	const legacy = boardConfigPaths(folder, LEGACY_CONFIG_FILE);
	for (const scope of ["global", "folder"] as const) {
		const path = paths[scope];
		const previousPath = legacy[scope];
		if (!path || (scope === "folder" && !trusted)) continue;
		const current = readDocument(path);
		const previous =
			previousPath && previousPath !== path ? readDocument(previousPath) : {};
		const oldBoard = previous["board"];
		if (
			!object(oldBoard) &&
			(scope !== "global" || current["board"] !== undefined)
		)
			continue;
		const newBoard = current["board"];
		const merged = {
			...(scope === "global" ? { enabledGlobally: object(oldBoard) } : {}),
			...(object(oldBoard) ? oldBoard : {}),
			...(object(newBoard) ? newBoard : {}),
		};
		const updated = { ...current, board: merged };
		readMode(path, scope, updated);
		writeDocument(path, updated);
		if (!previousPath || !object(oldBoard)) continue;
		delete previous["board"];
		if (Object.keys(previous).length) writeDocument(previousPath, previous);
		else rmSync(previousPath, { force: true });
	}
}

export function readBoardConfig(folder: string) {
	const paths = boardConfigPaths(folder);
	const legacy = boardConfigPaths(folder, LEGACY_CONFIG_FILE);
	const globalDoc = readDocument(paths.global);
	const globalMode = readMode(paths.global, "global", globalDoc);
	const folderDoc = paths.folder ? readDocument(paths.folder) : undefined;
	const folderMode =
		paths.folder && folderDoc
			? readMode(paths.folder, "folder", folderDoc)
			: undefined;
	const mode: BoardMode | undefined =
		folderMode ??
		(legacy.folder ? readMode(legacy.folder, "folder") : undefined);
	return {
		paths,
		folder: mode === undefined ? undefined : mode !== "off",
		folderMode: mode,
		global: (globalMode ?? "off") !== "off",
		globalMode: globalMode ?? "off",
		server:
			(paths.folder && folderDoc
				? readServer(paths.folder, folderDoc)
				: undefined) ?? readServer(paths.global, globalDoc),
	};
}

export function resolvePiBoardServer(
	folder: string,
): BoardServerConfig | undefined {
	const configured = readBoardConfig(folder).server;
	if (configured) return configured;
	const client = resolveCommsClientConnection();
	if (!client) return undefined;
	return {
		url: client.url,
		...(client.token ? { token: client.token } : {}),
		...(client.boardId ? { boardId: client.boardId } : {}),
	};
}

export function writeBoardModeConfig(
	folder: string,
	scope: "folder" | "global",
	mode: BoardMode,
) {
	const path = boardConfigPaths(folder)[scope];
	if (!path)
		throw new Error(
			"This folder's config is the global config; use a session override instead",
		);
	readMode(path, scope);
	const document = readDocument(path);
	const board = object(document["board"]) ? { ...document["board"] } : {};
	const field = scope === "global" ? "enabledGlobally" : "enabled";
	board[field] = mode !== "off";
	board["mode"] = mode;
	document["board"] = board;
	writeDocument(path, document);
}

export type BoardSummarySelection = "luna" | "custom";
export type BoardSummaryModel = {
	provider: string;
	model: string;
	reasoning: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
};

const LUNA_SUMMARY_MODEL: BoardSummaryModel = {
	provider: "openai-codex",
	model: "gpt-6-luna",
	reasoning: "high",
};

export function readBoardSummaryConfig(folder: string) {
	const path = boardConfigPaths(folder).global;
	const document = readDocument(path);
	const board = object(document["board"]) ? document["board"] : {};
	const summary = board["summary"];
	if (summary !== undefined && !object(summary))
		throw new Error(`${path}: board.summary must be an object`);
	const automatic = summary?.["automatic"] ?? false;
	if (typeof automatic !== "boolean")
		throw new Error(`${path}: board.summary.automatic must be true or false`);
	const selection = summary?.["selection"] ?? "luna";
	if (selection !== "luna" && selection !== "custom")
		throw new Error(`${path}: board.summary.selection must be luna or custom`);
	return { path, automatic, selection, custom: summary?.["custom"] };
}

function customSummaryModel(value: unknown, path: string): BoardSummaryModel {
	const instruction = `Edit board.summary.custom in ${path}: set provider, model and reasoning (off|minimal|low|medium|high|xhigh|max)`;
	if (!object(value)) throw new Error(instruction);
	const { provider, model, reasoning } = value;
	if (
		typeof provider !== "string" ||
		!provider.trim() ||
		typeof model !== "string" ||
		!model.trim() ||
		(reasoning !== "off" &&
			reasoning !== "minimal" &&
			reasoning !== "low" &&
			reasoning !== "medium" &&
			reasoning !== "high" &&
			reasoning !== "xhigh" &&
			reasoning !== "max")
	)
		throw new Error(instruction);
	return { provider, model, reasoning };
}

export function resolveBoardSummaryModel(folder: string): BoardSummaryModel {
	const config = readBoardSummaryConfig(folder);
	return config.selection === "luna"
		? { ...LUNA_SUMMARY_MODEL }
		: customSummaryModel(config.custom, config.path);
}

export function writeBoardSummarySelection(
	folder: string,
	selection: BoardSummarySelection,
) {
	const config = readBoardSummaryConfig(folder);
	const document = readDocument(config.path);
	const board = object(document["board"]) ? { ...document["board"] } : {};
	const summary = object(board["summary"]) ? { ...board["summary"] } : {};
	summary["luna"] = {
		...(object(summary["luna"]) ? summary["luna"] : {}),
		...LUNA_SUMMARY_MODEL,
	};
	if (summary["custom"] === undefined)
		summary["custom"] = { provider: "", model: "", reasoning: "high" };
	summary["selection"] = selection;
	board["summary"] = summary;
	document["board"] = board;
	writeDocument(config.path, document);
}

export function writeBoardSummaryAutomatic(folder: string, automatic: boolean) {
	const config = readBoardSummaryConfig(folder);
	const document = readDocument(config.path);
	const board = object(document["board"]) ? { ...document["board"] } : {};
	const summary = object(board["summary"]) ? { ...board["summary"] } : {};
	summary["automatic"] = automatic;
	board["summary"] = summary;
	document["board"] = board;
	writeDocument(config.path, document);
}
