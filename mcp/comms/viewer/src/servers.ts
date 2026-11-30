import { randomUUID } from "node:crypto";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type {
	BoardDetail,
	BoardSummary,
	ThreadDetail,
	ThreadPage,
} from "@howaboua/agent-comms-core/archive";
import type { BoardSettings } from "@howaboua/agent-comms-core/settings";

export interface ServerLocation {
	url: string;
	token?: string;
	boardId: string | null;
}

export interface ServerProfile extends ServerLocation {
	name: string;
}

export function normalizeUrl(url: string): string {
	const parsed = new URL(url);
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
		throw new Error("Board server URL must use http:// or https://");
	return parsed.toString().replace(/\/$/, "");
}

export function validateProfileName(name: string): void {
	if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(name))
		throw new Error(
			"Use 1 to 64 letters, numbers, dots, underscores or hyphens for a profile name. Start with a letter or number.",
		);
}

function xdgConfigFile(app: string, file: string): string {
	const xdg = process.env["XDG_CONFIG_HOME"];
	return join(
		xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".config"),
		app,
		file,
	);
}

export function loadDefaultClientLocation(): ServerLocation | undefined {
	const file = xdgConfigFile("agent-comms", "client.json");
	let saved: { url?: unknown; token?: unknown; boardId?: unknown } | undefined;
	try {
		const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
		if (raw && typeof raw === "object" && !Array.isArray(raw))
			saved = raw as { url?: unknown; token?: unknown; boardId?: unknown };
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
			throw new Error(
				`Cannot read Comms client config at ${file}: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
	}
	const url =
		process.env["AGENT_COMMS_URL"] ??
		(typeof saved?.url === "string" ? saved.url : undefined);
	if (!url) return undefined;
	const token =
		process.env["AGENT_COMMS_TOKEN"] ??
		(typeof saved?.token === "string" ? saved.token : undefined);
	const boardId =
		process.env["AGENT_COMMS_BOARD_ID"] ??
		(typeof saved?.boardId === "string" ? saved.boardId : null);
	return {
		url: normalizeUrl(url),
		...(token ? { token } : {}),
		boardId: boardId || null,
	};
}

export function loadProfiles(): ServerProfile[] {
	const file = xdgConfigFile("comms-viewer", "servers.json");
	let data: unknown;
	try {
		data = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT")
			return [];
		throw new Error(
			`Cannot read server profiles at ${file}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
	if (!Array.isArray(data))
		throw new Error(`Invalid server profiles at ${file}`);
	const profiles: ServerProfile[] = [];
	const names = new Set<string>();
	for (const item of data as unknown[]) {
		if (
			typeof item !== "object" ||
			item === null ||
			!("name" in item) ||
			typeof item.name !== "string" ||
			names.has(item.name) ||
			!("url" in item) ||
			typeof item.url !== "string" ||
			!("boardId" in item) ||
			!(
				item.boardId === null ||
				(typeof item.boardId === "string" && item.boardId.length > 0)
			) ||
			("token" in item &&
				item.token !== undefined &&
				typeof item.token !== "string")
		)
			throw new Error(`Invalid server profile at ${file}`);
		validateProfileName(item.name);
		names.add(item.name);
		profiles.push({
			name: item.name,
			url: normalizeUrl(item.url),
			...("token" in item && typeof item.token === "string" && item.token
				? { token: item.token }
				: {}),
			boardId: item.boardId,
		});
	}
	return profiles;
}

export function writeProfiles(profiles: ServerProfile[]): void {
	const file = xdgConfigFile("comms-viewer", "servers.json");
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const temp = `${file}.${randomUUID()}.tmp`;
	try {
		writeFileSync(temp, JSON.stringify(profiles, null, 2) + "\n", {
			mode: 0o600,
			flag: "wx",
		});
		renameSync(temp, file);
	} finally {
		rmSync(temp, { force: true });
	}
}

export class BoardServerClient {
	readonly location: ServerLocation;
	constructor(location: ServerLocation) {
		this.location = { ...location, url: normalizeUrl(location.url) };
	}

	async request<T>(
		path: string,
		init: {
			method?: string;
			body?: unknown;
			params?: URLSearchParams;
			signal?: AbortSignal;
		} = {},
	): Promise<T> {
		const url = new URL(`${this.location.url}${path}`);
		if (init.params)
			for (const [key, value] of init.params) url.searchParams.set(key, value);
		const headers: Record<string, string> = {};
		if (this.location.token)
			headers["Authorization"] = `Bearer ${this.location.token}`;
		if (init.body !== undefined) headers["Content-Type"] = "application/json";
		const timeout = AbortSignal.timeout(330_000);
		const signal = init.signal
			? AbortSignal.any([init.signal, timeout])
			: timeout;
		const response = await fetch(url, {
			method: init.method ?? "GET",
			headers,
			...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
			signal,
		});
		const text = await response.text();
		let data: unknown;
		try {
			data = text ? JSON.parse(text) : {};
		} catch {
			throw new Error(
				`Board server returned non-JSON response (${response.status}).`,
			);
		}
		if (!response.ok) {
			const message =
				data &&
				typeof data === "object" &&
				"error" in data &&
				typeof data.error === "string"
					? data.error
					: `Board server error (${response.status}).`;
			throw new Error(message);
		}
		return data as T;
	}

	index(signal?: AbortSignal) {
		return this.request<BoardSummary[]>("/api/boards", {
			...(signal ? { signal } : {}),
		});
	}

	detail(boardId: string, signal?: AbortSignal) {
		return this.request<BoardDetail>("/api/board", {
			params: new URLSearchParams({ boardId }),
			...(signal ? { signal } : {}),
		});
	}

	threads(boardId: string, params: URLSearchParams, signal?: AbortSignal) {
		const query = new URLSearchParams(params);
		query.set("boardId", boardId);
		return this.request<ThreadPage>("/api/threads", {
			params: query,
			...(signal ? { signal } : {}),
		});
	}

	thread(
		boardId: string,
		id: string,
		params: URLSearchParams,
		signal?: AbortSignal,
	) {
		const query = new URLSearchParams(params);
		query.set("boardId", boardId);
		query.set("id", id);
		return this.request<ThreadDetail>("/api/thread", {
			params: query,
			...(signal ? { signal } : {}),
		});
	}

	admin(
		boardId: string,
		operation: object,
		author?: string,
		invocationId?: string,
		model?: string,
		signal?: AbortSignal,
	) {
		return this.request<Record<string, unknown>>("/api/admin", {
			method: "POST",
			body: {
				board_id: boardId,
				...(author !== undefined ? { author } : {}),
				...(invocationId !== undefined ? { invocation_id: invocationId } : {}),
				...(model !== undefined ? { model } : {}),
				operation,
			},
			...(signal ? { signal } : {}),
		});
	}

	models(signal?: AbortSignal) {
		return this.request<{ models: unknown[] }>("/api/models", {
			...(signal ? { signal } : {}),
		});
	}

	readSettings(signal?: AbortSignal) {
		return this.request<BoardSettings>("/api/settings", {
			...(signal ? { signal } : {}),
		});
	}

	writeSettings(settings: BoardSettings, signal?: AbortSignal) {
		return this.request<BoardSettings>("/api/settings", {
			method: "PUT",
			body: settings,
			...(signal ? { signal } : {}),
		});
	}
}
