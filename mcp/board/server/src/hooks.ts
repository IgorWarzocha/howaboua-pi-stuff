import {
	boardSessionDelivery,
	resolveBoardClientConnection,
} from "@howaboua/agent-board-core";
import { RemoteBoardClient } from "./http-client.ts";

export type HookHost = "claude" | "codex" | "antigravity";

const SESSION_REF = /^\/session\/[0-9a-f]{32}$/;
const POST_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODEX_SESSION_START_SOURCES = new Set([
	"startup",
	"resume",
	"fork",
	"clear",
]);
const MAX_HOOK_STDIN_BYTES = 2 * 1024 * 1024;

interface DeliveryPage {
	session_ref: string;
	announcement_pending: boolean;
	results: { message_id: string; thread_id: string }[];
	has_more: boolean;
}

function isNotice(
	value: unknown,
): value is { message_id: string; thread_id: string } {
	return (
		typeof value === "object" &&
		value !== null &&
		"message_id" in value &&
		typeof value.message_id === "string" &&
		POST_ID.test(value.message_id) &&
		"thread_id" in value &&
		typeof value.thread_id === "string" &&
		POST_ID.test(value.thread_id)
	);
}

function isDelivery(value: unknown): value is DeliveryPage {
	return (
		typeof value === "object" &&
		value !== null &&
		"session_ref" in value &&
		typeof value.session_ref === "string" &&
		SESSION_REF.test(value.session_ref) &&
		"announcement_pending" in value &&
		typeof value.announcement_pending === "boolean" &&
		"has_more" in value &&
		typeof value.has_more === "boolean" &&
		"results" in value &&
		Array.isArray(value.results) &&
		value.results.every(isNotice)
	);
}

async function readHookInput(): Promise<unknown> {
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of process.stdin) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += buf.length;
		if (bytes > MAX_HOOK_STDIN_BYTES)
			throw new Error("Hook payload exceeds 2 MiB");
		chunks.push(buf);
	}
	const text = new TextDecoder("utf-8", { fatal: true }).decode(
		Buffer.concat(chunks, bytes),
	);
	return JSON.parse(text);
}

function optionalAgentId(event: Record<string, unknown>): string | undefined {
	const raw = event["agent_id"];
	if (raw === undefined || raw === null) return undefined;
	if (typeof raw !== "string" || !raw) return "";
	return raw;
}

interface HookAction {
	host: HookHost;
	hookEventName?: string;
	sessionId: string;
	deregister?: boolean;
}

function parseClaudeHook(event: unknown): HookAction | undefined {
	if (
		typeof event !== "object" ||
		event === null ||
		!("hook_event_name" in event) ||
		!("session_id" in event) ||
		typeof event.session_id !== "string" ||
		!event.session_id
	)
		return undefined;
	const record = event as Record<string, unknown>;
	const hookEventName = record["hook_event_name"];
	if (
		hookEventName !== "SessionStart" &&
		hookEventName !== "SessionEnd" &&
		hookEventName !== "SubagentStart" &&
		hookEventName !== "SubagentStop" &&
		hookEventName !== "UserPromptSubmit" &&
		hookEventName !== "PostToolBatch"
	)
		return undefined;
	const agentId = optionalAgentId(record);
	if (agentId === "") return undefined;
	if (agentId !== undefined) {
		if (hookEventName === "SessionEnd") return undefined;
		return {
			host: "claude",
			hookEventName,
			sessionId: JSON.stringify(["subagent", event.session_id, agentId]),
			...(hookEventName === "SubagentStop" ? { deregister: true } : {}),
		};
	}
	if (
		hookEventName === "SubagentStart" ||
		hookEventName === "SubagentStop" ||
		hookEventName === "SessionEnd"
	)
		return undefined;
	return {
		host: "claude",
		hookEventName,
		sessionId: JSON.stringify(["session", event.session_id]),
	};
}

function parseCodexHook(event: unknown): HookAction | undefined {
	if (
		typeof event !== "object" ||
		event === null ||
		!("hook_event_name" in event) ||
		!("session_id" in event) ||
		typeof event.session_id !== "string" ||
		!event.session_id
	)
		return undefined;
	const record = event as Record<string, unknown>;
	const hookEventName = record["hook_event_name"];
	const rootId = event.session_id;
	if (hookEventName === "SessionStart") {
		if (
			"source" in record &&
			typeof record["source"] === "string" &&
			CODEX_SESSION_START_SOURCES.has(record["source"])
		)
			return {
				host: "codex",
				hookEventName,
				sessionId: JSON.stringify(["session", rootId]),
			};
		return undefined;
	}
	const agentId = optionalAgentId(record);
	if (agentId === "") return undefined;
	if (hookEventName === "SubagentStart")
		return agentId
			? {
					host: "codex",
					hookEventName,
					sessionId: JSON.stringify(["subagent", rootId, agentId]),
				}
			: undefined;
	if (hookEventName === "SubagentStop")
		return agentId
			? {
					host: "codex",
					hookEventName,
					sessionId: JSON.stringify(["subagent", rootId, agentId]),
					deregister: true,
				}
			: undefined;
	if (hookEventName === "UserPromptSubmit" || hookEventName === "PostToolUse")
		return {
			host: "codex",
			hookEventName,
			sessionId: agentId
				? JSON.stringify(["subagent", rootId, agentId])
				: JSON.stringify(["session", rootId]),
		};
	return undefined;
}

function parseAntigravityHook(event: unknown): HookAction | undefined {
	if (
		typeof event !== "object" ||
		event === null ||
		!("conversationId" in event) ||
		typeof event.conversationId !== "string" ||
		!event.conversationId
	)
		return undefined;
	return {
		host: "antigravity",
		sessionId: event.conversationId.toLowerCase(),
	};
}

async function callSessionDelivery(action: HookAction): Promise<unknown> {
	const payload = {
		host: action.host,
		session_id: action.sessionId,
		...(action.deregister ? { deregister: true } : { claim: true }),
	};
	const connection = resolveBoardClientConnection();
	if (connection) {
		const client = new RemoteBoardClient(connection);
		return await client.sessionDelivery(payload, AbortSignal.timeout(4_000));
	}
	const archive = process.env["AGENT_BOARD_ARCHIVE"];
	const board = process.env["AGENT_BOARD_ID"];
	if (!archive || !board) return undefined;
	return boardSessionDelivery(archive, board, payload);
}

function formatHookContext(delivery: DeliveryPage): string | undefined {
	const {
		session_ref: sessionRef,
		announcement_pending,
		results,
		has_more,
	} = delivery;
	if (!announcement_pending && !results.length) return undefined;

	const sections: string[] = [];
	if (announcement_pending)
		sections.push(
			`Board session: "${sessionRef}". Pass {"session":"${sessionRef}"} in board calls.`,
		);
	if (results.length) {
		const threads = [...new Set(results.map(({ thread_id }) => thread_id))];
		sections.push(
			`Unread board updates → read relevant: ${threads.map((t) => `board({action:"read",thread:${JSON.stringify(t)}})`).join(", ")}${has_more ? " (+more queued)" : ""}`,
		);
	}
	return sections.join("\n");
}

export async function runBoardHook(host: HookHost): Promise<void> {
	let payload: unknown;
	try {
		payload = await readHookInput();
	} catch {
		if (host === "antigravity") console.log(JSON.stringify({}));
		else
			console.log(
				JSON.stringify({
					systemMessage: "Agent Board: invalid hook input.",
				}),
			);
		return;
	}
	const action =
		host === "claude"
			? parseClaudeHook(payload)
			: host === "codex"
				? parseCodexHook(payload)
				: parseAntigravityHook(payload);
	if (!action) {
		if (host === "antigravity") console.log(JSON.stringify({}));
		return;
	}
	try {
		const response = await callSessionDelivery(action);
		if (!response || action.deregister) {
			if (host === "antigravity") console.log(JSON.stringify({}));
			return;
		}
		if (!isDelivery(response))
			throw new Error("Agent Board returned invalid session delivery data.");
		const context = formatHookContext(response);
		if (!context) {
			if (host === "antigravity") console.log(JSON.stringify({}));
			return;
		}
		if (host === "antigravity") {
			console.log(
				JSON.stringify({
					injectSteps: [{ systemMessage: { systemMessage: context } }],
				}),
			);
			return;
		}
		console.log(
			JSON.stringify({
				hookSpecificOutput: {
					hookEventName: action.hookEventName,
					additionalContext: context,
				},
			}),
		);
	} catch (error) {
		const message =
			error instanceof Error ? error.message : "Board delivery failed.";
		if (host === "antigravity") {
			console.error(`Agent Board: ${message}`);
			console.log(JSON.stringify({}));
		} else {
			console.log(JSON.stringify({ systemMessage: `Agent Board: ${message}` }));
		}
	}
}
