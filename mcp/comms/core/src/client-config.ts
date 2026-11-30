import { randomUUID } from "node:crypto";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
	compile,
	int,
	obj,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-schema";

export const DEFAULT_COMMS_PORT = 47985;
export const BOARD_ID_PATTERN = /^[a-zA-Z0-9_.-]+$/;
export const AUTHOR_LABEL_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function agentCommsConfigPath(filename: string): string {
	const xdg = process.env["XDG_CONFIG_HOME"];
	return join(
		xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".config"),
		"agent-comms",
		filename,
	);
}

function defaultCommsHome(): string {
	const home = process.env["AGENT_COMMS_HOME"];
	if (home && isAbsolute(home)) return home;
	return join(homedir(), ".agents", "howaboua-agent-comms");
}

export function defaultBoardArchivePath(): string {
	return join(defaultCommsHome(), "board.sqlite");
}

export function defaultNotesArchivePath(): string {
	return join(defaultCommsHome(), "notes.sqlite");
}

export function writeAtomicJsonFile(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const temp = `${path}.${randomUUID()}.tmp`;
	try {
		writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", {
			mode: 0o600,
			flag: "wx",
		});
		renameSync(temp, path);
	} finally {
		rmSync(temp, { force: true });
	}
}

export function readOptionalJsonFile(path: string): unknown {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT")
			return undefined;
		throw error;
	}
}

const ClientConfigSchema = obj(
	{
		url: str({ minLength: 1 }),
		token: opt(str({ minLength: 1 })),
		boardId: opt(str({ pattern: BOARD_ID_PATTERN.source })),
		author: opt(str({ pattern: AUTHOR_LABEL_PATTERN.source })),
	},
	{ open: false },
);
export type CommsClientConfig = Static<typeof ClientConfigSchema>;
const clientValidator = compile(ClientConfigSchema);

const ServerConfigSchema = obj(
	{
		archivePath: str({ minLength: 1 }),
		notesPath: opt(str({ minLength: 1 })),
		host: str({ minLength: 1 }),
		port: int({ minimum: 1, maximum: 65535 }),
		token: opt(str({ minLength: 1 })),
		defaultBoardId: opt(str({ pattern: BOARD_ID_PATTERN.source })),
	},
	{ open: false },
);
export type CommsServerConfig = Static<typeof ServerConfigSchema>;
const serverValidator = compile(ServerConfigSchema);

export function normalizeServerUrl(url: string): string {
	const parsed = new URL(url);
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
		throw new Error("Comms server URL must use http:// or https://");
	return parsed.toString().replace(/\/$/, "");
}

export function isLoopbackHost(host: string): boolean {
	return (
		host === "127.0.0.1" ||
		host === "::1" ||
		host === "localhost" ||
		host === "[::1]"
	);
}

export function readCommsClientConfig(): CommsClientConfig | undefined {
	const file = agentCommsConfigPath("client.json");
	try {
		const raw = readOptionalJsonFile(file);
		if (raw === undefined) return undefined;
		const parsed = clientValidator.validate(raw);
		if (!parsed.ok)
			throw new Error("Expected { url, token?, boardId?, author? }");
		return { ...parsed.value, url: normalizeServerUrl(parsed.value.url) };
	} catch (error) {
		throw new Error(
			`Cannot read Comms client config at ${file}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

export function writeCommsClientConfig(
	value: CommsClientConfig,
): CommsClientConfig {
	const parsed = clientValidator.validate({
		...value,
		url: normalizeServerUrl(value.url),
	});
	if (!parsed.ok) throw new Error("Invalid Comms client configuration");
	writeAtomicJsonFile(agentCommsConfigPath("client.json"), parsed.value);
	return parsed.value;
}

export function readCommsServerConfig(): CommsServerConfig | undefined {
	const file = agentCommsConfigPath("server.json");
	try {
		const raw = readOptionalJsonFile(file);
		if (raw === undefined) return undefined;
		const parsed = serverValidator.validate(raw);
		if (!parsed.ok)
			throw new Error(
				"Expected { archivePath, notesPath?, host, port, token?, defaultBoardId? }",
			);
		return {
			...parsed.value,
			archivePath: resolve(parsed.value.archivePath),
			...(parsed.value.notesPath
				? { notesPath: resolve(parsed.value.notesPath) }
				: {}),
		};
	} catch (error) {
		throw new Error(
			`Cannot read Comms server config at ${file}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

export function writeCommsServerConfig(
	value: CommsServerConfig,
): CommsServerConfig {
	const normalized: CommsServerConfig = {
		...value,
		archivePath: resolve(value.archivePath),
		...(value.notesPath ? { notesPath: resolve(value.notesPath) } : {}),
	};
	const parsed = serverValidator.validate(normalized);
	if (!parsed.ok) throw new Error("Invalid Comms server configuration");
	if (!isLoopbackHost(parsed.value.host) && !parsed.value.token)
		throw new Error(
			"Non-loopback Comms server binding requires a bearer token",
		);
	writeAtomicJsonFile(agentCommsConfigPath("server.json"), parsed.value);
	return parsed.value;
}

export function resolveCommsClientConnection(overrides?: {
	url?: string;
	token?: string;
	boardId?: string;
	author?: string;
}): CommsClientConfig | undefined {
	const saved = readCommsClientConfig();
	const url = overrides?.url ?? process.env["AGENT_COMMS_URL"] ?? saved?.url;
	if (!url) return undefined;
	const token =
		overrides?.token ?? process.env["AGENT_COMMS_TOKEN"] ?? saved?.token;
	const boardId =
		overrides?.boardId ?? process.env["AGENT_COMMS_BOARD_ID"] ?? saved?.boardId;
	const author =
		overrides?.author ?? process.env["AGENT_COMMS_AUTHOR"] ?? saved?.author;
	if (boardId !== undefined && !BOARD_ID_PATTERN.test(boardId))
		throw new Error("Invalid Board ID");
	if (author !== undefined && !AUTHOR_LABEL_PATTERN.test(author))
		throw new Error(
			"Author label must be 1-64 letters, digits, underscores or hyphens",
		);
	return {
		url: normalizeServerUrl(url),
		...(token ? { token } : {}),
		...(boardId ? { boardId } : {}),
		...(author ? { author } : {}),
	};
}
