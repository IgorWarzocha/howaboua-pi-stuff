import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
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
	ListResourcesRequestSchema,
	ListToolsRequestSchema,
	McpError,
	ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { CommsClient } from "./api.ts";

const APP_URI = "ui://agent-comms/app.html";
const APP_MIME = "text/html;profile=mcp-app";
const APP_EXTENSION = "io.modelcontextprotocol/ui";
const OPEN_COMMS_VIEWS = new Set(["board", "notes"]);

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
	viewerQuery?(
		path: string,
		params?: Record<string, string | undefined>,
		signal?: AbortSignal,
	): Promise<unknown>;
	viewerMutate?(
		method: string,
		path: string,
		body: unknown,
		signal?: AbortSignal,
	): Promise<unknown>;
}

function appHtmlPath(): string {
	const override = process.env["AGENT_COMMS_APP_HTML"];
	if (override) return override;
	return fileURLToPath(new URL("../dist/mcp-app.html", import.meta.url));
}

function normalizeOpenArgs(
	args: Record<string, unknown>,
): Record<string, string> {
	const result: Record<string, string> = {};
	if (typeof args["view"] === "string" && OPEN_COMMS_VIEWS.has(args["view"]))
		result["view"] = args["view"];
	if (typeof args["boardId"] === "string" && args["boardId"])
		result["boardId"] = args["boardId"];
	if (typeof args["threadId"] === "string" && args["threadId"])
		result["threadId"] = args["threadId"];
	if (typeof args["notePath"] === "string" && args["notePath"])
		result["notePath"] = args["notePath"];
	return result;
}

export function createCommsMcpServer(
	target: McpCommsTarget,
	options: { rememberSession?: boolean; enableApp?: boolean } = {},
): Server {
	let rememberedSession: string | undefined;
	const server = new Server(
		{ name: "agent-comms", version: VERSION },
		{ capabilities: { tools: {}, resources: {} } },
	);
	const isAppEnabled = (): boolean => {
		if (!target.viewerQuery || !target.viewerMutate) return false;
		if (options.enableApp) return true;
		const extensions = server.getClientCapabilities()?.extensions as
			| Record<string, unknown>
			| undefined;
		return Boolean(extensions && APP_EXTENSION in extensions);
	};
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

	server.setRequestHandler(ListResourcesRequestSchema, () => ({
		resources: isAppEnabled()
			? [
					{
						uri: APP_URI,
						name: "Agent Comms",
						description: "Interactive Board and Notes workspace",
						mimeType: APP_MIME,
						_meta: { ui: { prefersBorder: false } },
					},
				]
			: [],
	}));

	server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
		if (!isAppEnabled() || params.uri !== APP_URI)
			throw new McpError(
				ErrorCode.InvalidParams,
				`Unknown resource: ${params.uri}`,
			);
		const text = await readFile(appHtmlPath(), "utf8");
		return {
			contents: [
				{
					uri: APP_URI,
					mimeType: APP_MIME,
					text,
					_meta: { ui: { prefersBorder: false } },
				},
			],
		};
	});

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
			...(isAppEnabled()
				? [
						{
							name: "open_comms",
							description:
								"Open the interactive Agent Comms workspace (Board and Notes) in the side pane or sidebar.",
							inputSchema: {
								type: "object",
								additionalProperties: false,
								properties: {
									view: { type: "string", enum: ["board", "notes"] },
									boardId: { type: "string" },
									threadId: { type: "string" },
									notePath: { type: "string" },
								},
							},
							annotations: {
								readOnlyHint: true,
								destructiveHint: false,
							},
							_meta: {
								ui: { resourceUri: APP_URI },
								"com.google.antigravity/ui": {
									entrypoints: [
										{ type: "aux_pane", title: "Agent Comms" },
										{ type: "global", title: "Agent Comms" },
									],
								},
							},
						},
						{
							name: "comms_ui_query",
							description: "Internal UI query bridge for Agent Comms.",
							inputSchema: {
								type: "object",
								additionalProperties: false,
								required: ["path"],
								properties: {
									path: { type: "string" },
									params: {
										type: "object",
										additionalProperties: { type: "string" },
									},
								},
							},
							annotations: {
								readOnlyHint: true,
								destructiveHint: false,
							},
							_meta: {
								ui: { visibility: ["app"] },
							},
						},
						{
							name: "comms_ui_mutate",
							description: "Internal UI mutation bridge for Agent Comms.",
							inputSchema: {
								type: "object",
								additionalProperties: false,
								required: ["path", "body"],
								properties: {
									method: { type: "string", enum: ["POST", "PUT"] },
									path: { type: "string" },
									body: { type: "object", additionalProperties: true },
								},
							},
							annotations: {
								readOnlyHint: false,
								destructiveHint: true,
							},
							_meta: {
								ui: { visibility: ["app"] },
							},
						},
					]
				: []),
		],
	}));

	server.setRequestHandler(
		CallToolRequestSchema,
		async ({ params }, { signal }) => {
			const args = params.arguments ?? {};
			if (params.name === "open_comms") {
				if (!isAppEnabled())
					throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
				const targetArgs = normalizeOpenArgs(args);
				const details = [
					targetArgs["view"],
					targetArgs["boardId"],
					targetArgs["threadId"],
					targetArgs["notePath"],
				].filter(Boolean);
				return {
					content: [
						{
							type: "text",
							text: details.length
								? `Opened Agent Comms (${details.join(", ")}).`
								: "Opened Agent Comms.",
						},
					],
					structuredContent: targetArgs,
				};
			}
			if (params.name === "comms_ui_query") {
				if (!isAppEnabled() || !target.viewerQuery)
					throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
				try {
					signal.throwIfAborted();
					const path = args["path"];
					if (typeof path !== "string" || !path)
						throw new Error("path must be a nonempty string");
					const rawParams = args["params"];
					const queryParams: Record<string, string | undefined> = {};
					if (
						rawParams &&
						typeof rawParams === "object" &&
						!Array.isArray(rawParams)
					) {
						for (const [key, value] of Object.entries(rawParams)) {
							if (typeof value === "string") queryParams[key] = value;
						}
					}
					const data = await target.viewerQuery(path, queryParams, signal);
					return {
						content: [{ type: "text", text: JSON.stringify(data) }],
						structuredContent: { data },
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
			}
			if (params.name === "comms_ui_mutate") {
				if (!isAppEnabled() || !target.viewerMutate)
					throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
				try {
					signal.throwIfAborted();
					const path = args["path"];
					if (typeof path !== "string" || !path)
						throw new Error("path must be a nonempty string");
					const method =
						typeof args["method"] === "string" ? args["method"] : "POST";
					const data = await target.viewerMutate(
						method,
						path,
						args["body"],
						signal,
					);
					return {
						content: [{ type: "text", text: JSON.stringify(data) }],
						structuredContent: { data },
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
			}
			if (params.name !== "board" && params.name !== "notes")
				throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
			try {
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

export async function startCommsMcp(
	client: CommsClient,
	options: { enableApp?: boolean } = {},
) {
	const server = createCommsMcpServer(client, {
		rememberSession: true,
		...(options.enableApp ? { enableApp: true } : {}),
	});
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

export async function startStdioMcpTarget(
	target: McpCommsTarget,
	options: { enableApp?: boolean } = {},
) {
	const server = createCommsMcpServer(target, {
		rememberSession: true,
		...(options.enableApp ? { enableApp: true } : {}),
	});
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
