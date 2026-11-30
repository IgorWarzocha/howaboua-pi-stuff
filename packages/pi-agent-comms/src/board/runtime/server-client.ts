import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { type BoardParams, MUTATIONS } from "../contract.js";
import { type BoardServerConfig, resolvePiBoardServer } from "../config.js";

const SESSION_REF = /^\/session\/[0-9a-f]{32}$/;
const POST_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface ServerDeliveryPage {
	session_ref: string;
	announcement_pending: boolean;
	results: { message_id: string; thread_id: string }[];
	has_more: boolean;
}

function isDeliveryPage(value: unknown): value is ServerDeliveryPage {
	return (
		typeof value === "object" &&
		value !== null &&
		"session_ref" in value &&
		typeof value.session_ref === "string" &&
		SESSION_REF.test(value.session_ref) &&
		"announcement_pending" in value &&
		typeof value.announcement_pending === "boolean" &&
		"results" in value &&
		Array.isArray(value.results) &&
		value.results.every(
			(item) =>
				typeof item === "object" &&
				item !== null &&
				"message_id" in item &&
				typeof item.message_id === "string" &&
				POST_ID.test(item.message_id) &&
				"thread_id" in item &&
				typeof item.thread_id === "string" &&
				POST_ID.test(item.thread_id),
		)
	);
}

function sessionKey(
	server: BoardServerConfig,
	boardId: string | undefined,
	sessionId: string,
) {
	return JSON.stringify([server.url, boardId ?? "", sessionId]);
}

async function postJson<T>(
	server: BoardServerConfig,
	path: string,
	body: unknown,
	signal?: AbortSignal,
): Promise<T> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (server.token) headers["Authorization"] = `Bearer ${server.token}`;
	const timeout = AbortSignal.timeout(30_000);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	const response = await fetch(`${server.url}${path}`, {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		signal: combined,
	});
	const text = await response.text();
	let data: unknown;
	try {
		data = text ? JSON.parse(text) : {};
	} catch {
		throw new Error(
			`Board server returned non-JSON response (${response.status})`,
		);
	}
	if (!response.ok) {
		const message =
			data &&
			typeof data === "object" &&
			"error" in data &&
			typeof data.error === "string"
				? data.error
				: `Board server error (${response.status})`;
		throw new Error(message);
	}
	return data as T;
}

export class PiServerBoardClient {
	private readonly sessions = new Map<string, string>();

	requireServer(ctx: ExtensionContext): BoardServerConfig {
		const server = resolvePiBoardServer(ctx.sessionManager.getCwd());
		if (!server)
			throw new Error(
				"Board server is not configured. Run `agent-board setup` or set board.server in pi-agent-comms.json.",
			);
		return server;
	}

	private async ensureSessionRef(
		server: BoardServerConfig,
		boardId: string,
		sessionId: string,
		signal?: AbortSignal,
	): Promise<string> {
		const key = sessionKey(server, boardId, sessionId);
		const cached = this.sessions.get(key);
		if (cached) return cached;
		const page = await postJson<unknown>(
			server,
			"/api/session-delivery",
			{
				board_id: boardId,
				host: "pi",
				session_id: sessionId,
			},
			signal,
		);
		if (!isDeliveryPage(page))
			throw new Error("Board server returned invalid session enrollment");
		this.sessions.set(key, page.session_ref);
		return page.session_ref;
	}

	async execute(
		ctx: ExtensionContext,
		params:
			| (BoardParams & { action: BoardParams["action"] })
			| { action?: never },
		requestId: string,
		signal?: AbortSignal,
	): Promise<unknown> {
		const server = this.requireServer(ctx);
		const sessionId = ctx.sessionManager.getSessionId();
		const action = params.action;
		const isReadWithBoard =
			action !== undefined &&
			!MUTATIONS.has(action) &&
			"board" in params &&
			typeof params.board === "string";
		const targetBoard = isReadWithBoard
			? (params.board as string)
			: server.boardId;
		const requestPayload = isReadWithBoard
			? Object.fromEntries(
					Object.entries(params).filter(([key]) => key !== "board"),
				)
			: params;
		const isBoardIndex =
			action === "list" && "of" in params && params.of === "boards";
		const sessionRef =
			!isBoardIndex && targetBoard
				? await this.ensureSessionRef(server, targetBoard, sessionId, signal)
				: undefined;
		return postJson<Record<string, unknown>>(
			server,
			"/api/call",
			{
				...(targetBoard ? { board_id: targetBoard } : {}),
				...(sessionRef ? { session_ref: sessionRef } : {}),
				invocation_id: requestId,
				request: requestPayload,
			},
			signal,
		);
	}

	async catchup(
		pi: ExtensionAPI,
		ctx: ExtensionContext,
		reportAvailability: (ctx: ExtensionContext, error?: unknown) => void,
	): Promise<{ content: string; accepted: () => void }> {
		const empty = { content: "", accepted: () => {} };
		let server: BoardServerConfig;
		try {
			server = this.requireServer(ctx);
		} catch (error) {
			reportAvailability(ctx, error);
			return empty;
		}
		const sessionId = ctx.sessionManager.getSessionId();
		try {
			const page = await postJson<unknown>(
				server,
				"/api/session-delivery",
				{
					...(server.boardId ? { board_id: server.boardId } : {}),
					host: "pi",
					session_id: sessionId,
				},
				ctx.signal,
			);
			if (!isDeliveryPage(page))
				throw new Error("Invalid Board server delivery response");
			if (ctx.sessionManager.getSessionId() !== sessionId) return empty;
			this.sessions.set(
				sessionKey(server, server.boardId, sessionId),
				page.session_ref,
			);
			reportAvailability(ctx);
			const ids = page.results.map((post) => post.message_id);
			const nested = pi
				.getActiveTools()
				.some((tool) => ["exec", "code", "notebook"].includes(tool));
			const content = page.results.length
				? `\n\nUnread board updates→read task-relevant threads: ${[
						...new Set(page.results.map((post) => post.thread_id)),
					]
						.map((thread) => {
							const args = JSON.stringify({
								action: "read",
								thread,
							});
							return nested ? `tools.board(${args})` : `board ${args}`;
						})
						.join("; ")}`
				: "";
			return {
				content,
				accepted: () => {
					if (!ids.length && !page.announcement_pending) return;
					void postJson(server, "/api/session-delivery", {
						...(server.boardId ? { board_id: server.boardId } : {}),
						host: "pi",
						session_id: sessionId,
						ack: ids,
						announcement: page.announcement_pending,
					}).catch((error: unknown) => reportAvailability(ctx, error));
				},
			};
		} catch (error) {
			reportAvailability(ctx, error);
			return empty;
		}
	}
}
