import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import {
	boardSessionDelivery,
	type CommsServerConfig,
	isLoopbackHost,
	NotesStore,
} from "@howaboua/agent-comms-core";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createCommsClient, listBoardSummaryModels } from "./api.ts";
import { resolveCommsArchivePaths } from "./archive-paths.ts";
import { createCommsMcpServer } from "./mcp.ts";
import { ServerClosureRunner } from "./queue-worker.ts";
import {
	executeLocalViewerMutation,
	executeLocalViewerQuery,
	type LocalViewerContext,
	VIEWER_MUTATION_ROUTES,
	VIEWER_QUERY_PATHS,
	ViewerApiError,
} from "./viewer-api.ts";

const PROTOCOL = "agent-comms/1";
const MAX_BODY_BYTES = 512 * 1024;
const QUERY_PATHS = new Set<string>(VIEWER_QUERY_PATHS);

const WEB_ASSETS = new Map<string, readonly [string, string]>([
	["/", ["../web/index.html", "text/html; charset=utf-8"]],
	["/app.js", ["../dist/web/app.js", "text/javascript; charset=utf-8"]],
	["/style.css", ["../web/style.css", "text/css; charset=utf-8"]],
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

async function readJsonBody(
	req: IncomingMessage,
	maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
	const rawType = req.headers["content-type"];
	const mediaType =
		typeof rawType === "string"
			? rawType.split(";", 1)[0]?.trim().toLowerCase()
			: undefined;
	if (mediaType !== "application/json")
		throw new HttpError(415, "Content-Type must be application/json");
	const chunks: Buffer[] = [];
	let bytes = 0;
	// Leave the socket open long enough to respond with 413 on overflow.
	for await (const chunk of req.iterator({ destroyOnReturn: false })) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += buf.length;
		if (bytes > maxBytes)
			throw new HttpError(413, `Request body exceeds ${maxBytes / 1024} KiB`);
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

function checkRequestOrigin(
	req: IncomingMessage,
	requireLoopbackHost: boolean,
): { status: number; message: string } | undefined {
	const rawHost = req.headers.host;
	const hostUrl =
		typeof rawHost === "string" && rawHost.trim()
			? URL.parse(`http://${rawHost}`)
			: null;
	if (requireLoopbackHost && (!hostUrl || !isLoopbackHost(hostUrl.hostname)))
		return { status: 403, message: "Invalid Host header" };
	const rawOrigin = req.headers.origin;
	if (rawOrigin !== undefined) {
		const origin = typeof rawOrigin === "string" ? URL.parse(rawOrigin) : null;
		if (
			!origin ||
			!hostUrl ||
			(origin.protocol !== "http:" && origin.protocol !== "https:") ||
			origin.host !== hostUrl.host
		)
			return { status: 403, message: "Cross-origin request forbidden" };
	}
	return undefined;
}

export async function startCommsHttpServer(config: CommsServerConfig) {
	if (!isLoopbackHost(config.host) && !config.token)
		throw new Error(
			"Refusing to bind non-loopback address without a bearer token",
		);
	const { archivePath, notesPath } = resolveCommsArchivePaths(
		config.archivePath,
		config.notesPath,
	);
	const runner = new ServerClosureRunner(archivePath);
	const abortAll = new AbortController();

	function clientFor(
		boardId: string | undefined,
		options?: { author?: string; sessionRef?: string; model?: string },
	) {
		return createCommsClient({
			archivePath,
			notesPath,
			...(boardId === undefined ? {} : { boardId }),
			...(options?.author ? { author: options.author } : {}),
			...(options?.sessionRef ? { sessionRef: options.sessionRef } : {}),
			...(options?.model ? { summary: { model: options.model } } : {}),
			useSavedSettings: true,
			onClosureQueued: (queuedBoard) => runner.kick(queuedBoard),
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
			const status =
				error instanceof ViewerApiError || error instanceof HttpError
					? error.status
					: 400;
			writeJson(res, status, {
				error: error instanceof Error ? error.message : String(error),
			});
		});
	});
	server.headersTimeout = 10_000;
	server.requestTimeout = 360_000;
	server.maxHeadersCount = 50;

	const viewerContext: LocalViewerContext = {
		archivePath,
		notesPath,
		protocol: PROTOCOL,
		defaultBoardId: config.defaultBoardId,
		clientFor,
		listModels: listBoardSummaryModels,
	};

	function requestSignal(res: ServerResponse, timeoutMs?: number): AbortSignal {
		const controller = new AbortController();
		res.once("close", () => controller.abort());
		return AbortSignal.any([
			abortAll.signal,
			controller.signal,
			...(timeoutMs === undefined ? [] : [AbortSignal.timeout(timeoutMs)]),
		]);
	}

	const requireLoopbackHost = isLoopbackHost(config.host);

	async function handle(
		req: IncomingMessage,
		res: ServerResponse,
	): Promise<void> {
		const originError = checkRequestOrigin(req, requireLoopbackHost);
		if (originError) {
			writeJson(res, originError.status, { error: originError.message });
			return;
		}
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
			const headerBoard =
				req.headers["x-comms-board"] ?? req.headers["x-board-id"];
			const boardId =
				url.searchParams.get("board") ??
				(typeof headerBoard === "string" && headerBoard
					? headerBoard
					: undefined) ??
				config.defaultBoardId;
			const authorHeader =
				req.headers["x-comms-author"] ?? req.headers["x-board-author"];
			const author =
				typeof authorHeader === "string" && authorHeader
					? authorHeader
					: undefined;
			const sessionHeader =
				req.headers["x-comms-session"] ?? req.headers["x-board-session"];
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
			const mcpServer = createCommsMcpServer(client, {
				enableApp:
					url.searchParams.get("app") === "1" ||
					req.headers["x-comms-app"] === "1",
			});
			const transport = new StreamableHTTPServerTransport({
				enableJsonResponse: true,
			});
			res.once("close", () => {
				void transport.close();
				void mcpServer.close();
			});
			await mcpServer.connect(transport);
			await transport.handleRequest(req, res, parsedBody);
			return;
		}

		if (req.method === "GET" && QUERY_PATHS.has(url.pathname)) {
			const timeoutMs = url.pathname === "/api/models" ? 15_000 : undefined;
			const result = await executeLocalViewerQuery(
				viewerContext,
				url.pathname,
				url.searchParams,
				requestSignal(res, timeoutMs),
			);
			writeJson(res, 200, result);
			return;
		}

		if (
			req.method &&
			url.pathname in VIEWER_MUTATION_ROUTES &&
			VIEWER_MUTATION_ROUTES[
				url.pathname as keyof typeof VIEWER_MUTATION_ROUTES
			] === req.method
		) {
			const body = await readJsonBody(req);
			const result = await executeLocalViewerMutation(
				viewerContext,
				req.method,
				url.pathname,
				body,
				requestSignal(res),
			);
			const status =
				url.pathname === "/api/boards" &&
				result &&
				typeof result === "object" &&
				"created" in result &&
				result.created === true
					? 201
					: 200;
			writeJson(res, status, result);
			return;
		}

		if (req.method === "POST" && url.pathname === "/api/notes/call") {
			const payload = parseObject(await readJsonBody(req, Infinity));
			const author = optionalString(payload["author"], "author");
			const sessionRef =
				optionalString(payload["session"], "session") ??
				optionalString(payload["session_ref"], "session_ref");
			const surface =
				payload["surface"] === "mcp" ? ("mcp" as const) : undefined;
			const client = clientFor(undefined, {
				...(author ? { author } : {}),
				...(sessionRef ? { sessionRef } : {}),
			});
			const request = payload["request"] ?? {};
			const result = await client.callNotes(
				request,
				requestSignal(res),
				surface,
			);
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
			const includeNotes = payload["include_notes"] === true;
			const { board_id: _ignored, ...request } = payload;
			const delivery = boardSessionDelivery(archivePath, boardId, request);
			if (
				includeNotes &&
				"session_ref" in delivery &&
				typeof delivery.session_ref === "string"
			) {
				const store = new NotesStore(notesPath, false);
				try {
					const recent_notes = store
						.recentNotes(delivery.session_ref, 5)
						.map((note) => note.path);
					writeJson(res, 200, { ...delivery, recent_notes });
				} finally {
					store.close();
				}
				return;
			}
			writeJson(res, 200, delivery);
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
