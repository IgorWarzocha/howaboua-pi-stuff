import {
	BOARD_ACTIONS,
	type BoardAction,
	type BoardSettings,
	type BoardSummary,
	type CommsClientConfig,
	resolveCommsClientConnection,
} from "@howaboua/agent-comms-core";
import type { McpCommsTarget } from "./mcp.ts";
import {
	assertViewerMutationRoute,
	assertViewerQueryPath,
	normalizeViewerMutationBody,
} from "./viewer-api.ts";

export interface RemoteClientOptions {
	url?: string;
	token?: string;
	boardId?: string;
	author?: string;
	sessionRef?: string;
}

export interface SessionDeliveryPayload {
	board_id?: string;
	host: "antigravity" | "claude" | "codex" | "pi";
	session_id: string;
	claim?: boolean;
	ack?: string[];
	announcement?: boolean;
	include_notes?: boolean;
	deregister?: boolean;
}

export interface RemoteSummaryCatalog {
	models: {
		provider: string;
		model: string;
		name: string;
		reasoning_levels: string[];
	}[];
}

export class RemoteCommsClient implements McpCommsTarget {
	readonly url: string;
	readonly token: string | undefined;
	readonly boardId: string | undefined;
	readonly author: string | undefined;
	readonly sessionRef: string | undefined;
	readonly pinnedSession: boolean;
	readonly actions: readonly BoardAction[];

	constructor(config: CommsClientConfig, sessionRef?: string) {
		this.url = config.url;
		this.token = config.token;
		this.boardId = config.boardId;
		this.author = config.author;
		this.sessionRef = sessionRef;
		this.pinnedSession = sessionRef !== undefined;
		this.actions = config.boardId !== undefined ? BOARD_ACTIONS : ["list"];
	}

	static fromEnvironment(options?: RemoteClientOptions): RemoteCommsClient {
		const resolved = resolveCommsClientConnection(options);
		if (!resolved)
			throw new Error(
				"No Comms server configured. Run `agent-comms setup` or set AGENT_COMMS_URL / --archive.",
			);
		return new RemoteCommsClient(resolved, options?.sessionRef);
	}

	private async requestJson<T>(
		path: string,
		init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
	): Promise<T> {
		const headers: Record<string, string> = {};
		if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
		if (init.body !== undefined) headers["Content-Type"] = "application/json";
		const response = await fetch(`${this.url}${path}`, {
			method: init.method ?? "GET",
			headers,
			...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
			signal: init.signal ?? AbortSignal.timeout(330_000),
		});
		const text = await response.text();
		let data: unknown;
		try {
			data = text ? JSON.parse(text) : {};
		} catch {
			throw new Error(
				`Comms server returned non-JSON response (${response.status})`,
			);
		}
		if (!response.ok) {
			const message =
				data &&
				typeof data === "object" &&
				"error" in data &&
				typeof data.error === "string"
					? data.error
					: `Comms server error (${response.status})`;
			throw new Error(message);
		}
		return data as T;
	}

	health(signal?: AbortSignal) {
		return this.requestJson<{ ok: boolean; protocol: string }>("/health", {
			signal: signal ?? AbortSignal.timeout(5_000),
		});
	}

	status(signal?: AbortSignal) {
		return this.requestJson<{
			defaultBoardId: string | null;
			boards: BoardSummary[];
		}>("/api/status", {
			signal: signal ?? AbortSignal.timeout(5_000),
		});
	}

	listBoards(signal?: AbortSignal) {
		return this.requestJson<BoardSummary[]>("/api/boards", {
			signal: signal ?? AbortSignal.timeout(5_000),
		});
	}

	createBoard(boardId?: string, signal?: AbortSignal) {
		return this.requestJson<{ board_id: string; created: boolean }>(
			"/api/boards",
			{
				method: "POST",
				body: boardId ? { board_id: boardId } : {},
				signal: signal ?? AbortSignal.timeout(10_000),
			},
		);
	}

	listModels(signal?: AbortSignal) {
		return this.requestJson<RemoteSummaryCatalog>("/api/models", {
			signal: signal ?? AbortSignal.timeout(15_000),
		});
	}

	readSettings(signal?: AbortSignal) {
		return this.requestJson<BoardSettings>("/api/settings", {
			signal: signal ?? AbortSignal.timeout(5_000),
		});
	}

	writeSettings(settings: unknown, signal?: AbortSignal) {
		return this.requestJson<BoardSettings>("/api/settings", {
			method: "PUT",
			body: settings,
			signal: signal ?? AbortSignal.timeout(5_000),
		});
	}

	sessionDelivery(payload: SessionDeliveryPayload, signal?: AbortSignal) {
		return this.requestJson<Record<string, unknown>>("/api/session-delivery", {
			method: "POST",
			body: {
				...(this.boardId ? { board_id: this.boardId } : {}),
				...payload,
			},
			signal: signal ?? AbortSignal.timeout(4_000),
		});
	}

	async call(
		request: unknown = {},
		invocationId?: unknown,
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>> {
		return this.requestJson<Record<string, unknown>>("/api/call", {
			method: "POST",
			body: {
				...(this.boardId ? { board_id: this.boardId } : {}),
				...(this.author ? { author: this.author } : {}),
				...(this.sessionRef ? { session_ref: this.sessionRef } : {}),
				...(invocationId !== undefined ? { invocation_id: invocationId } : {}),
				...(surface ? { surface } : {}),
				request,
			},
			...(signal ? { signal } : {}),
		});
	}

	async callNotes(
		request: unknown = {},
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>> {
		return this.requestJson<Record<string, unknown>>("/api/notes/call", {
			method: "POST",
			body: {
				...(this.author ? { author: this.author } : {}),
				...(this.sessionRef ? { session_ref: this.sessionRef } : {}),
				...(surface ? { surface } : {}),
				request,
			},
			...(signal ? { signal } : {}),
		});
	}

	async viewerQuery(
		rawPath: string,
		params?: Record<string, string | undefined>,
		signal?: AbortSignal,
	): Promise<unknown> {
		const path = assertViewerQueryPath(rawPath);
		const query = new URLSearchParams();
		if (params) {
			for (const [key, value] of Object.entries(params)) {
				if (value !== undefined && value !== "") query.set(key, value);
			}
		}
		if (
			(path === "/api/board" ||
				path === "/api/threads" ||
				path === "/api/thread") &&
			!query.has("boardId") &&
			this.boardId
		)
			query.set("boardId", this.boardId);
		const suffix = query.toString() ? `?${query.toString()}` : "";
		const data = await this.requestJson<unknown>(`${path}${suffix}`, {
			...(signal ? { signal } : {}),
		});
		if (
			path === "/api/status" &&
			data &&
			typeof data === "object" &&
			!Array.isArray(data)
		) {
			const record = data as Record<string, unknown>;
			return {
				...record,
				defaultBoardId: this.boardId ?? record["defaultBoardId"] ?? null,
				defaultAuthor: this.author ?? record["defaultAuthor"] ?? null,
			};
		}
		return data;
	}

	async viewerMutate(
		rawMethod: string,
		rawPath: string,
		body: unknown,
		signal?: AbortSignal,
	): Promise<unknown> {
		const route = assertViewerMutationRoute(rawMethod, rawPath);
		const normalized = normalizeViewerMutationBody(route.path, body, {
			boardId: this.boardId,
			author: this.author,
		});
		return this.requestJson<unknown>(route.path, {
			method: route.method,
			body: normalized,
			...(signal ? { signal } : {}),
		});
	}
}
