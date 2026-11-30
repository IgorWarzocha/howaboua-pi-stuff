import {
	ensureArchiveBoard,
	NotesStore,
	openBoardArchive,
	readBoardSettings,
	writeBoardSettings,
} from "@howaboua/agent-comms-core";

export const VIEWER_QUERY_PATHS = [
	"/api/status",
	"/api/boards",
	"/api/board",
	"/api/threads",
	"/api/thread",
	"/api/notes/agents",
	"/api/notes/list",
	"/api/notes/read",
	"/api/settings",
	"/api/models",
] as const;

export type ViewerQueryPath = (typeof VIEWER_QUERY_PATHS)[number];

export const VIEWER_MUTATION_ROUTES = {
	"/api/boards": "POST",
	"/api/call": "POST",
	"/api/admin": "POST",
	"/api/settings": "PUT",
} as const;

export type ViewerMutationPath = keyof typeof VIEWER_MUTATION_ROUTES;
export type ViewerMutationMethod =
	(typeof VIEWER_MUTATION_ROUTES)[ViewerMutationPath];

const QUERY_PATH_SET = new Set<string>(VIEWER_QUERY_PATHS);

export class ViewerApiError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export function assertViewerQueryPath(path: string): ViewerQueryPath {
	if (!QUERY_PATH_SET.has(path))
		throw new ViewerApiError(400, `Unsupported viewer query path: ${path}`);
	return path as ViewerQueryPath;
}

export function assertViewerMutationRoute(
	method: string,
	path: string,
): { method: ViewerMutationMethod; path: ViewerMutationPath } {
	if (!(path in VIEWER_MUTATION_ROUTES))
		throw new ViewerApiError(400, `Unsupported viewer mutation path: ${path}`);
	const typedPath = path as ViewerMutationPath;
	const expected = VIEWER_MUTATION_ROUTES[typedPath];
	if (method.toUpperCase() !== expected)
		throw new ViewerApiError(
			400,
			`Expected ${expected} for ${typedPath}, got ${method}`,
		);
	return { method: expected, path: typedPath };
}

interface ViewerTargetClient {
	call(
		request: unknown,
		invocationId?: unknown,
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>>;
	admin(
		operationInput: unknown,
		invocationId?: unknown,
		signal?: AbortSignal,
	): Promise<Record<string, unknown>>;
}

export interface LocalViewerContext {
	archivePath: string;
	notesPath: string;
	protocol: string;
	defaultBoardId?: string | undefined;
	defaultAuthor?: string | undefined;
	clientFor: (
		boardId: string | undefined,
		options?: { author?: string; sessionRef?: string; model?: string },
	) => ViewerTargetClient;
	listModels: (signal?: AbortSignal) => Promise<unknown>;
	onKickClosure?: (boardId: string) => void;
}

function parseObject(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new ViewerApiError(400, "Expected JSON object body");
	return value as Record<string, unknown>;
}

function optionalString(value: unknown, field: string): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || !value)
		throw new ViewerApiError(400, `${field} must be a nonempty string`);
	return value;
}

function toSearchParams(
	params?: URLSearchParams | Record<string, string | undefined>,
): URLSearchParams {
	if (params instanceof URLSearchParams) return params;
	const search = new URLSearchParams();
	if (!params) return search;
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined && value !== "") search.set(key, value);
	}
	return search;
}

export async function executeLocalViewerQuery(
	ctx: LocalViewerContext,
	rawPath: string,
	rawParams?: URLSearchParams | Record<string, string | undefined>,
	signal?: AbortSignal,
): Promise<unknown> {
	signal?.throwIfAborted();
	const path = assertViewerQueryPath(rawPath);
	const params = toSearchParams(rawParams);

	switch (path) {
		case "/api/status": {
			const reader = openBoardArchive(ctx.archivePath);
			try {
				return {
					protocol: ctx.protocol,
					defaultBoardId: ctx.defaultBoardId ?? null,
					...(ctx.defaultAuthor ? { defaultAuthor: ctx.defaultAuthor } : {}),
					boards: reader.index(),
				};
			} finally {
				reader.close();
			}
		}
		case "/api/boards": {
			const reader = openBoardArchive(ctx.archivePath);
			try {
				return reader.index();
			} finally {
				reader.close();
			}
		}
		case "/api/board": {
			const board = params.get("boardId") ?? ctx.defaultBoardId ?? "";
			const reader = openBoardArchive(ctx.archivePath);
			try {
				return reader.detail(board);
			} finally {
				reader.close();
			}
		}
		case "/api/threads": {
			const board = params.get("boardId") ?? ctx.defaultBoardId ?? "";
			const reader = openBoardArchive(ctx.archivePath);
			try {
				return reader.threads(board, params);
			} finally {
				reader.close();
			}
		}
		case "/api/thread": {
			const board = params.get("boardId") ?? ctx.defaultBoardId ?? "";
			const id = params.get("id") ?? "";
			const reader = openBoardArchive(ctx.archivePath);
			try {
				return reader.thread(board, id, params);
			} finally {
				reader.close();
			}
		}
		case "/api/models":
			return await ctx.listModels(signal);
		case "/api/settings":
			return readBoardSettings();
		case "/api/notes/agents": {
			const store = new NotesStore(ctx.notesPath, false);
			try {
				return { agents: store.listAgents() };
			} finally {
				store.close();
			}
		}
		case "/api/notes/list": {
			const agent = params.get("agent") || undefined;
			const cursor = params.get("cursor") || undefined;
			const query = params.get("q")?.trim() || undefined;
			const store = new NotesStore(ctx.notesPath, false);
			try {
				return query
					? store.search("/", query, {
							...(agent ? { agent } : {}),
							...(cursor ? { cursor } : {}),
						})
					: store.list("/", {
							...(agent ? { agent } : {}),
							...(cursor ? { cursor } : {}),
						});
			} finally {
				store.close();
			}
		}
		case "/api/notes/read": {
			const notePath = params.get("path") ?? "";
			if (!notePath) throw new ViewerApiError(400, "path is required");
			const store = new NotesStore(ctx.notesPath, false);
			try {
				const note = store.getFullNote(notePath);
				if (!note) throw new ViewerApiError(404, `Note not found: ${notePath}`);
				return note;
			} finally {
				store.close();
			}
		}
	}
}

export async function executeLocalViewerMutation(
	ctx: LocalViewerContext,
	rawMethod: string,
	rawPath: string,
	body: unknown,
	signal?: AbortSignal,
): Promise<unknown> {
	signal?.throwIfAborted();
	const { path } = assertViewerMutationRoute(rawMethod, rawPath);

	switch (path) {
		case "/api/boards": {
			const payload = parseObject(body);
			const boardId = optionalString(payload["board_id"], "board_id");
			const ownerFolder = optionalString(
				payload["owner_folder"],
				"owner_folder",
			);
			return ensureArchiveBoard(ctx.archivePath, boardId, ownerFolder);
		}
		case "/api/settings":
			return writeBoardSettings(body);
		case "/api/call": {
			const payload = parseObject(body);
			const boardId =
				optionalString(payload["board_id"], "board_id") ?? ctx.defaultBoardId;
			const author =
				optionalString(payload["author"], "author") ?? ctx.defaultAuthor;
			const sessionRef =
				optionalString(payload["session"], "session") ??
				optionalString(payload["session_ref"], "session_ref");
			const model = optionalString(payload["model"], "model");
			const surface =
				payload["surface"] === "mcp" ? ("mcp" as const) : undefined;
			const client = ctx.clientFor(boardId, {
				...(author ? { author } : {}),
				...(sessionRef ? { sessionRef } : {}),
				...(model ? { model } : {}),
			});
			const result = await client.call(
				payload["request"] ?? {},
				payload["invocation_id"],
				signal,
				surface,
			);
			if (boardId && result["queued"] === true) ctx.onKickClosure?.(boardId);
			return result;
		}
		case "/api/admin": {
			const payload = parseObject(body);
			const boardId =
				optionalString(payload["board_id"], "board_id") ?? ctx.defaultBoardId;
			const author =
				optionalString(payload["author"], "author") ?? ctx.defaultAuthor;
			const model = optionalString(payload["model"], "model");
			const operation = payload["operation"];
			const client = ctx.clientFor(boardId, {
				...(author ? { author } : {}),
				...(model ? { model } : {}),
			});
			const result = await client.admin(
				operation,
				payload["invocation_id"],
				signal,
			);
			if (
				boardId &&
				operation &&
				typeof operation === "object" &&
				"op" in operation &&
				(operation.op === "queue_thread" || operation.op === "retry_queue")
			)
				ctx.onKickClosure?.(boardId);
			return result;
		}
	}
}

export function normalizeViewerMutationBody(
	path: ViewerMutationPath,
	body: unknown,
	defaults: { boardId?: string | undefined; author?: string | undefined },
): unknown {
	if (path !== "/api/call" && path !== "/api/admin") return body;
	const payload = parseObject(body);
	const next: Record<string, unknown> = { ...payload };
	if (next["board_id"] === undefined && defaults.boardId !== undefined)
		next["board_id"] = defaults.boardId;
	const hasSession =
		next["session"] !== undefined || next["session_ref"] !== undefined;
	if (!hasSession && next["author"] === undefined)
		next["author"] = defaults.author ?? "human";
	return next;
}
