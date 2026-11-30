import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	type BoardServerConfig,
	resolvePiBoardServer,
} from "../board/config.js";

function requireNotesServer(ctx: ExtensionContext): BoardServerConfig {
	const server = resolvePiBoardServer(ctx.sessionManager.getCwd());
	if (!server)
		throw new Error(
			"Comms server is not configured for server notes. Run `agent-comms setup` or set board.server in pi-agent-comms.json.",
		);
	return server;
}

async function requestNotesServerJson(
	ctx: ExtensionContext,
	path: string,
	options: {
		method: "GET" | "POST";
		body?: unknown;
		timeoutMs: number;
		signal?: AbortSignal;
		allowNotFound?: boolean;
	},
): Promise<Record<string, unknown> | undefined> {
	const server = requireNotesServer(ctx);
	const headers: Record<string, string> = {};
	if (options.body !== undefined) headers["Content-Type"] = "application/json";
	if (server.token) headers["Authorization"] = `Bearer ${server.token}`;
	const timeout = AbortSignal.timeout(options.timeoutMs);
	const combined = options.signal
		? AbortSignal.any([options.signal, timeout])
		: timeout;
	const response = await fetch(`${server.url}${path}`, {
		method: options.method,
		headers,
		...(options.body !== undefined
			? { body: JSON.stringify(options.body) }
			: {}),
		signal: combined,
	});
	if (options.allowNotFound && response.status === 404) return undefined;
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
	if (!data || typeof data !== "object" || Array.isArray(data))
		throw new Error("Comms server returned invalid notes response");
	return data as Record<string, unknown>;
}

export async function executeServerNotes(
	ctx: ExtensionContext,
	agentRoot: string,
	request: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	const data = await requestNotesServerJson(ctx, "/api/notes/call", {
		method: "POST",
		body: {
			session_ref: agentRoot,
			request,
		},
		timeoutMs: 30_000,
		...(signal ? { signal } : {}),
	});
	if (!data) throw new Error("Comms server returned empty notes response");
	return data;
}

export async function readFullServerNote(
	ctx: ExtensionContext,
	canonicalPath: string,
	signal?: AbortSignal,
): Promise<string | undefined> {
	const data = await requestNotesServerJson(
		ctx,
		`/api/notes/read?path=${encodeURIComponent(canonicalPath)}`,
		{
			method: "GET",
			timeoutMs: 10_000,
			allowNotFound: true,
			...(signal ? { signal } : {}),
		},
	);
	if (!data) return undefined;
	if (typeof data["content"] !== "string")
		throw new Error("Comms server returned invalid note record");
	return data["content"];
}
