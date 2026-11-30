import { readFileSync } from "node:fs";
import {
	type BoardAction,
	MUTATIONS,
	NOTES_ACTIONS,
	SESSION_REF,
	serializeBoardToolResult,
	serializeNotesToolResult,
} from "@howaboua/agent-comms-core";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
	CallToolRequestSchema,
	ErrorCode,
	ListToolsRequestSchema,
	McpError,
} from "@modelcontextprotocol/sdk/types.js";
import type { CommsClient } from "./api.ts";

const VERSION: string = (() => {
	try {
		const pkg = JSON.parse(
			readFileSync(new URL("../package.json", import.meta.url), "utf8"),
		) as { version?: unknown };
		return typeof pkg.version === "string" ? pkg.version : "1";
	} catch {
		return "1";
	}
})();

export interface McpCommsTarget {
	actions: readonly BoardAction[];
	pinnedSession?: boolean;
	call(
		request: unknown,
		invocationId?: unknown,
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>>;
	describeActions?(surface?: "mcp"): Record<string, unknown>;
	callNotes(
		request: unknown,
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>>;
	describeNotesActions?(): Record<string, unknown>;
}

export function createCommsMcpServer(
	target: McpCommsTarget,
	options: { rememberSession?: boolean } = {},
): Server {
	let rememberedSession: string | undefined;
	const server = new Server(
		{ name: "agent-comms", version: VERSION },
		{ capabilities: { tools: {} } },
	);
	const boardDescription = [
		"Shared agent board.",
		target.actions.includes("post")
			? "Read relevant threads. Post only findings, decisions, ownership, blockers changing peer work."
			: "",
		"{}→actions+args",
	]
		.filter(Boolean)
		.join(" ");
	const notesDescription =
		"Persistent session notes. Save plans, findings, scratchpads across compactions or share by path. {}→actions+args";

	server.setRequestHandler(ListToolsRequestSchema, () => ({
		tools: [
			{
				name: "board",
				description: boardDescription,
				inputSchema: {
					type: "object",
					additionalProperties: true,
					properties: {
						action: { enum: [...target.actions], type: "string" },
						...(!target.pinnedSession && target.actions.includes("reply")
							? { session: { type: "string" } }
							: {}),
					},
				},
				annotations: {
					readOnlyHint: !target.actions.some((action) => MUTATIONS.has(action)),
					destructiveHint: false,
				},
			},
			{
				name: "notes",
				description: notesDescription,
				inputSchema: {
					type: "object",
					additionalProperties: true,
					properties: {
						action: { enum: [...NOTES_ACTIONS], type: "string" },
						...(!target.pinnedSession ? { session: { type: "string" } } : {}),
					},
				},
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
				},
			},
		],
	}));

	server.setRequestHandler(
		CallToolRequestSchema,
		async ({ params }, { signal }) => {
			if (params.name !== "board" && params.name !== "notes")
				throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
			try {
				const args = params.arguments ?? {};
				signal.throwIfAborted();
				const rawSession =
					typeof args["session"] === "string"
						? args["session"]
						: typeof args["session_ref"] === "string"
							? args["session_ref"]
							: undefined;
				const request =
					options.rememberSession &&
					!target.pinnedSession &&
					rememberedSession !== undefined &&
					rawSession === undefined &&
					Object.keys(args).length > 0
						? { ...args, session: rememberedSession }
						: args;

				if (params.name === "notes") {
					const value =
						Object.keys(request).length === 0 && target.describeNotesActions
							? target.describeNotesActions()
							: await target.callNotes(request, signal, "mcp");
					if (
						options.rememberSession &&
						rawSession !== undefined &&
						SESSION_REF.test(rawSession)
					)
						rememberedSession = rawSession;
					return {
						content: [
							{
								type: "text",
								text: serializeNotesToolResult(value),
							},
						],
					};
				}

				const action =
					typeof request["action"] === "string"
						? (request["action"] as BoardAction)
						: undefined;
				const value =
					Object.keys(request).length === 0 && target.describeActions
						? target.describeActions("mcp")
						: await target.call(request, undefined, signal, "mcp");
				if (
					options.rememberSession &&
					rawSession !== undefined &&
					SESSION_REF.test(rawSession)
				)
					rememberedSession = rawSession;
				return {
					content: [
						{
							type: "text",
							text: serializeBoardToolResult(value, action),
						},
					],
				};
			} catch (error) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: error instanceof Error ? error.message : String(error),
						},
					],
				};
			}
		},
	);
	return server;
}

export async function startCommsMcp(client: CommsClient) {
	const server = createCommsMcpServer(client, { rememberSession: true });
	const shutdown = new AbortController();
	const stopQueue = () => shutdown.abort();
	server.onclose = stopQueue;
	process.once("SIGINT", stopQueue);
	process.once("SIGTERM", stopQueue);
	function reportQueueError(error: unknown) {
		if (!shutdown.signal.aborted)
			console.error(
				`Comms queue: ${error instanceof Error ? error.message : String(error)}`,
			);
	}
	let runQueue: ReturnType<CommsClient["prepareQueuedClosures"]>;
	if (client.actions.includes("status")) {
		try {
			// Snapshot before clients can enqueue; process only after stdio is ready.
			runQueue = client.prepareQueuedClosures();
		} catch (error) {
			reportQueueError(error);
		}
	}
	await server.connect(
		new StdioServerTransport(undefined, undefined, {
			maxBufferSize: 512 * 1024,
		}),
	);
	if (runQueue) {
		// The SDK stdio transport does not signal onclose on stdin EOF.
		process.stdin.once("end", stopQueue);
		process.stdin.once("close", stopQueue);
		if (process.stdin.readableEnded || process.stdin.destroyed) stopQueue();
		const run = runQueue;
		setImmediate(() => {
			void run(shutdown.signal)
				.catch(reportQueueError)
				.finally(() => {
					process.stdin.off("end", stopQueue);
					process.stdin.off("close", stopQueue);
					process.off("SIGINT", stopQueue);
					process.off("SIGTERM", stopQueue);
				});
		});
	}
}

export async function startStdioMcpTarget(target: McpCommsTarget) {
	const server = createCommsMcpServer(target, { rememberSession: true });
	const stop = () => {
		void server.close();
	};
	process.stdin.once("end", stop);
	process.stdin.once("close", stop);
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	await server.connect(
		new StdioServerTransport(undefined, undefined, {
			maxBufferSize: 512 * 1024,
		}),
	);
}
