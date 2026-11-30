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

export async function executeServerNotes(
	ctx: ExtensionContext,
	agentRoot: string,
	request: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	const server = requireNotesServer(ctx);
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (server.token) headers["Authorization"] = `Bearer ${server.token}`;
	const timeout = AbortSignal.timeout(30_000);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	const response = await fetch(`${server.url}/api/notes/call`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			session_ref: agentRoot,
			request,
		}),
		signal: combined,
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
	if (!data || typeof data !== "object" || Array.isArray(data))
		throw new Error("Comms server returned invalid notes response");
	return data as Record<string, unknown>;
}
