import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { resolve } from "node:path";
import {
	type BoardServerConfig,
	boardSessionDelivery,
	ensureArchiveBoard,
	isLoopbackHost,
	openBoardArchive,
	readBoardSettings,
	writeBoardSettings,
} from "@howaboua/agent-board-core";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createBoardClient, listBoardSummaryModels } from "./api.ts";
import { createBoardMcpServer } from "./mcp.ts";
import { ServerClosureRunner } from "./queue-worker.ts";

const PROTOCOL = "agent-board/1";
const MAX_BODY_BYTES = 512 * 1024;

const WEB_ASSETS = new Map<string, readonly [string, string]>([
	["/", ["../web/index.html", "text/html; charset=utf-8"]],
	["/app.js", ["../web/app.js", "text/javascript; charset=utf-8"]],
	["/session.js", ["../web/session.js", "text/javascript; charset=utf-8"]],
	["/posts.js", ["../web/posts.js", "text/javascript; charset=utf-8"]],
	["/render.js", ["../web/render.js", "text/javascript; charset=utf-8"]],
	[
		"/navigation.js",
		["../web/navigation.js", "text/javascript; charset=utf-8"],
	],
	["/updates.js", ["../web/updates.js", "text/javascript; charset=utf-8"]],
	["/style.css", ["../web/style.css", "text/css; charset=utf-8"]],
	[
		"/vendor/marked.js",
		[import.meta.resolve("marked"), "text/javascript; charset=utf-8"],
	],
	[
		"/vendor/purify.js",
		[import.meta.resolve("dompurify"), "text/javascript; charset=utf-8"],
	],
]);

function checkBearer(req: IncomingMessage, token: string | undefined): boolean {
	if (!token) return true;
	const header = req.headers.authorization;
	if (!header?.startsWith("Bearer ")) return false;
	const provided = Buffer.from(header.slice(7));
	const expected = Buffer.from(token);
	return (
		provided.length === expected.length && timingSafeEqual(provided, expected)
	);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of req) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += buf.length;
		if (bytes > MAX_BODY_BYTES)
			throw new HttpError(413, "Request body exceeds 512 KiB");
		chunks.push(buf);
	}
	const raw = new TextDecoder("utf-8", { fatal: true }).decode(
		Buffer.concat(chunks, bytes),
	);
	return raw.trim() ? JSON.parse(raw) : {};
}

class HttpError extends Error {
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

function writeJson(res: ServerResponse, status: number, value: unknown): void {
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	res.end(JSON.stringify(value));
}

function parseObject(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new HttpError(400, "Expected JSON object body");
	return value as Record<string, unknown>;
}

function optionalString(value: unknown, field: string): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || !value)
		throw new HttpError(400, `${field} must be a nonempty string`);
	return value;
}

export async function startBoardHttpServer(config: BoardServerConfig) {
	if (!isLoopbackHost(config.host) && !config.token)
		throw new Error(
			"Refusing to bind non-loopback address without a bearer token",
		);
	const archivePath = resolve(config.archivePath);
	const runner = new ServerClosureRunner(archivePath);
	const abortAll = new AbortController();

	function clientFor(
		boardId: string | undefined,
		options?: { author?: string; sessionRef?: string; model?: string },
	) {
		return createBoardClient({
			archivePath,
			...(boardId === undefined ? {} : { boardId }),
			...(options?.author ? { author: options.author } : {}),
			...(options?.sessionRef ? { sessionRef: options.sessionRef } : {}),
			...(options?.model ? { summary: { model: options.model } } : {}),
			useSavedSettings: true,
		});
	}

	const server = createServer((req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
		);
		void handle(req, res).catch((error: unknown) => {
			if (res.headersSent) {
				res.destroy();
				return;
			}
			const status = error instanceof HttpError ? error.status : 400;
			writeJson(res, status, {
				error: error instanceof Error ? error.message : String(error),
			});
		});
	});
	server.headersTimeout = 10_000;
	server.requestTimeout = 360_000;
	server.maxHeadersCount = 50;

	async function handle(
		req: IncomingMessage,
		res: ServerResponse,
	): Promise<void> {
		const url = new URL(req.url ?? "/", "http://localhost");
		if (req.method === "GET" && url.pathname === "/health") {
			writeJson(res, 200, { ok: true, protocol: PROTOCOL });
			return;
		}
		if (url.pathname === "/mcp" || url.pathname.startsWith("/api/")) {
			if (!checkBearer(req, config.token)) {
				writeJson(res, 401, { error: "Unauthorized" });
				return;
			}
		}

		if (url.pathname === "/mcp") {
			const headerBoard = req.headers["x-board-id"];
			const boardId =
				url.searchParams.get("board") ??
				(typeof headerBoard === "string" && headerBoard
					? headerBoard
					: undefined) ??
				config.defaultBoardId;
			const authorHeader = req.headers["x-board-author"];
			const author =
				typeof authorHeader === "string" && authorHeader
					? authorHeader
					: undefined;
			const sessionHeader = req.headers["x-board-session"];
			const sessionRef =
				typeof sessionHeader === "string" && sessionHeader
					? sessionHeader
					: undefined;
			const parsedBody =
				req.method === "POST" ? await readJsonBody(req) : undefined;
			const client = clientFor(boardId, {
				...(author ? { author } : {}),
				...(sessionRef ? { sessionRef } : {}),
			});
			const mcpServer = createBoardMcpServer(client);
			const transport = new StreamableHTTPServerTransport({
				enableJsonResponse: true,
			});
			res.once("close", () => {
				void transport.close();
				void mcpServer.close();
			});
			await mcpServer.connect(transport);
			await transport.handleRequest(req, res, parsedBody);
			if (boardId && parsedBody && isStatusCloseBody(parsedBody))
				runner.kick(boardId);
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/status") {
			const reader = openBoardArchive(archivePath);
			try {
				writeJson(res, 200, {
					protocol: PROTOCOL,
					defaultBoardId: config.defaultBoardId ?? null,
					boards: reader.index(),
				});
			} finally {
				reader.close();
			}
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/boards") {
			const reader = openBoardArchive(archivePath);
			try {
				writeJson(res, 200, reader.index());
			} finally {
				reader.close();
			}
			return;
		}

		if (req.method === "POST" && url.pathname === "/api/boards") {
			const payload = parseObject(await readJsonBody(req));
			const boardId = optionalString(payload["board_id"], "board_id");
			const ownerFolder = optionalString(
				payload["owner_folder"],
				"owner_folder",
			);
			const created = ensureArchiveBoard(archivePath, boardId, ownerFolder);
			writeJson(res, created.created ? 201 : 200, created);
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/board") {
			const board =
				url.searchParams.get("boardId") ?? config.defaultBoardId ?? "";
			const reader = openBoardArchive(archivePath);
			try {
				writeJson(res, 200, reader.detail(board));
			} finally {
				reader.close();
			}
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/threads") {
			const board =
				url.searchParams.get("boardId") ?? config.defaultBoardId ?? "";
			const reader = openBoardArchive(archivePath);
			try {
				writeJson(res, 200, reader.threads(board, url.searchParams));
			} finally {
				reader.close();
			}
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/thread") {
			const board =
				url.searchParams.get("boardId") ?? config.defaultBoardId ?? "";
			const id = url.searchParams.get("id") ?? "";
			const reader = openBoardArchive(archivePath);
			try {
				writeJson(res, 200, reader.thread(board, id, url.searchParams));
			} finally {
				reader.close();
			}
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/models") {
			const signal = AbortSignal.any([
				abortAll.signal,
				AbortSignal.timeout(15_000),
			]);
			writeJson(res, 200, await listBoardSummaryModels(signal));
			return;
		}

		if (req.method === "GET" && url.pathname === "/api/settings") {
			writeJson(res, 200, readBoardSettings());
			return;
		}

		if (req.method === "PUT" && url.pathname === "/api/settings") {
			const payload = await readJsonBody(req);
			writeJson(res, 200, writeBoardSettings(payload));
			return;
		}

		if (req.method === "POST" && url.pathname === "/api/call") {
			const payload = parseObject(await readJsonBody(req));
			const boardId =
				optionalString(payload["board_id"], "board_id") ??
				config.defaultBoardId;
			const author = optionalString(payload["author"], "author");
			const sessionRef =
				optionalString(payload["session"], "session") ??
				optionalString(payload["session_ref"], "session_ref");
			const model = optionalString(payload["model"], "model");
			const surface =
				payload["surface"] === "mcp" ? ("mcp" as const) : undefined;
			const client = clientFor(boardId, {
				...(author ? { author } : {}),
				...(sessionRef ? { sessionRef } : {}),
				...(model ? { model } : {}),
			});
			const request = payload["request"] ?? {};
			const invocationId = payload["invocation_id"];
			const controller = new AbortController();
			res.once("close", () => controller.abort());
			const signal = AbortSignal.any([abortAll.signal, controller.signal]);
			const result = await client.call(request, invocationId, signal, surface);
			if (boardId && result["queued"] === true) runner.kick(boardId);
			writeJson(res, 200, result);
			return;
		}

		if (req.method === "POST" && url.pathname === "/api/admin") {
			const payload = parseObject(await readJsonBody(req));
			const boardId =
				optionalString(payload["board_id"], "board_id") ??
				config.defaultBoardId;
			const author = optionalString(payload["author"], "author");
			const model = optionalString(payload["model"], "model");
			const operation = payload["operation"];
			const invocationId = payload["invocation_id"];
			const client = clientFor(boardId, {
				...(author ? { author } : {}),
				...(model ? { model } : {}),
			});
			const controller = new AbortController();
			res.once("close", () => controller.abort());
			const signal = AbortSignal.any([abortAll.signal, controller.signal]);
			const result = await client.admin(operation, invocationId, signal);
			if (
				boardId &&
				operation &&
				typeof operation === "object" &&
				"op" in operation &&
				(operation.op === "queue_thread" || operation.op === "retry_queue")
			)
				runner.kick(boardId);
			writeJson(res, 200, result);
			return;
		}

		if (req.method === "POST" && url.pathname === "/api/session-delivery") {
			const payload = parseObject(await readJsonBody(req));
			const boardId =
				optionalString(payload["board_id"], "board_id") ??
				config.defaultBoardId;
			if (!boardId)
				throw new HttpError(400, "board_id is required for session delivery");
			const { board_id: _ignored, ...request } = payload;
			writeJson(res, 200, boardSessionDelivery(archivePath, boardId, request));
			return;
		}

		if (req.method === "GET") {
			const asset = WEB_ASSETS.get(url.pathname);
			if (asset) {
				const content = await readFile(new URL(asset[0], import.meta.url));
				res.writeHead(200, { "Content-Type": asset[1] });
				res.end(content);
				return;
			}
		}

		writeJson(res, 404, { error: "Not found" });
	}

	await new Promise<void>((resolveListen, rejectListen) => {
		server.once("error", rejectListen);
		server.listen(config.port, config.host, () => {
			server.removeListener("error", rejectListen);
			resolveListen();
		});
	});
	runner.kickAll();
	return {
		server,
		address: server.address(),
		async close() {
			abortAll.abort();
			await runner.stop();
			server.close();
			server.closeAllConnections();
		},
	};
}

function isStatusCloseBody(body: unknown): boolean {
	if (!body || typeof body !== "object") return false;
	const items = Array.isArray(body) ? body : [body];
	return items.some((item) => {
		if (!item || typeof item !== "object" || !("params" in item)) return false;
		const params = (item as { params?: unknown }).params;
		if (!params || typeof params !== "object" || !("arguments" in params))
			return false;
		const args = (params as { arguments?: unknown }).arguments;
		if (!args || typeof args !== "object" || !("action" in args)) return false;
		const record = args as Record<string, unknown>;
		return (
			record["action"] === "status" &&
			(record["status"] === "completed" || record["status"] === "abandoned")
		);
	});
}
