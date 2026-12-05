import {
	bool,
	compile,
	int,
	lit,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-schema";
import { START_PLACEMENTS } from "./launch.js";
import { loadAgentProfileBlocking } from "./profiles.js";

const ACTIONS = [
	"list",
	"find",
	"focus",
	"spawn",
	"watch",
	"send",
	"sharing",
	"read",
	"reply",
] as const;
export const READ_SOURCES = ["latest", "visible", "recent"] as const;
const STATUSES = ["idle", "working", "blocked", "done", "unknown"] as const;
const SHARING_OPERATIONS = ["attach", "detach"] as const;
const SHARING_SCOPES = ["context", "board", "both"] as const;

const ACTION_FIELDS: Record<(typeof ACTIONS)[number], ReadonlySet<string>> = {
	list: new Set(["action", "machine"]),
	find: new Set(["action", "machine", "query", "status"]),
	focus: new Set(["action", "machine", "target", "voice", "handoff"]),
	spawn: new Set([
		"action",
		"machine",
		"agent_type",
		"name",
		"label",
		"placement",
		"workspace",
		"cwd",
		"message",
		"base",
		"blocking",
		"board_thread_id",
	]),
	watch: new Set(["action", "machine", "target", "enabled"]),
	send: new Set(["action", "machine", "target", "message", "task", "wait"]),
	sharing: new Set(["action", "machine", "target", "operation", "scope"]),
	read: new Set(["action", "machine", "target", "source", "lines"]),
	reply: new Set(["action", "machine", "target", "extension", "id", "message"]),
};
const targetFields = { target: opt(str()), machine: opt(str()) };
const commandsFlag = { ...lit(true), type: "boolean" } as const;
const AgentCommands = obj({ ...targetFields, commands: commandsFlag });
const checkAgentCommands = compile(AgentCommands).check;
const AgentsRequest = obj({
	action: {
		...oneOf(ACTIONS),
		type: "string",
	},
	...targetFields,
	voice: opt(bool()),
	handoff: opt(str()),
	agent_type: opt(str()),
	name: opt(
		str({
			description: "Agent name; derived from label when omitted",
		}),
	),
	label: opt(str()),
	placement: opt({
		...oneOf(START_PLACEMENTS),
		type: "string",
	}),
	workspace: opt(str()),
	cwd: opt(str()),
	message: opt(str()),
	task: opt(str()),
	wait: opt(bool()),
	base: opt(str({ description: "Review base branch" })),
	blocking: opt(
		bool({
			description:
				"Wait for delegated result; profile policy overrides spawn; default false",
		}),
	),
	enabled: opt(bool()),
	operation: opt({ ...oneOf(SHARING_OPERATIONS), type: "string" }),
	scope: opt({ ...oneOf(SHARING_SCOPES), type: "string" }),
	board_thread_id: opt(str({ minLength: 1 })),
	query: opt(str()),
	status: opt({
		...oneOf(STATUSES),
		type: "string",
	}),
	source: opt({
		...oneOf(READ_SOURCES),
		type: "string",
	}),
	lines: opt(int({ minimum: 1, maximum: 200 })),
	extension: opt(str()),
	id: opt(str()),
});
const checkAgentsRequest = compile(AgentsRequest).check;
export const AgentsParameters = {
	...obj(
		{
			action: opt({
				...oneOf(ACTIONS),
				type: "string",
			}),
			commands: opt(commandsFlag),
			...targetFields,
		},
		{ open: true },
	),
	additionalProperties: true,
};
type AgentRequest = Static<typeof AgentsRequest>;
export type AgentsParams = AgentRequest &
	(
		| { action: "watch"; enabled: boolean }
		| {
				action: "sharing";
				operation: (typeof SHARING_OPERATIONS)[number];
				scope: (typeof SHARING_SCOPES)[number];
		  }
		| { action: Exclude<AgentRequest["action"], "watch" | "sharing"> }
	);
export type AgentsToolParams = Static<typeof AgentsParameters>;
export type AgentsToolRequest =
	| (AgentsParams & { commands?: never })
	| (Static<typeof AgentCommands> & { action?: never })
	| { action?: never; commands?: never; target?: never; machine?: never };

export function requiredAgentField(
	value: string | undefined,
	field: string,
): string {
	if (!value?.trim()) throw new Error(`${field} is required for this action`);
	return value.trim();
}

export function parseAgentsRequest(input: unknown): AgentsToolRequest {
	if (input === undefined) return {};
	let value = input;
	if (typeof input === "string") {
		const text = input.trim();
		if (!text)
			throw new Error("agents request must be a JSON object; {}→actions+args");
		try {
			value = JSON.parse(text);
		} catch (error) {
			throw new Error(
				`agents request must be valid JSON: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error("agents request must be a JSON object");
	}
	if (Object.keys(value).length === 0) return {};
	const request = value as Record<string, unknown>;
	if (!("action" in request)) {
		if (request["commands"] === true) {
			if (!checkAgentCommands(request))
				throw new Error(
					"Invalid command discovery request; use commands:true with optional target and machine",
				);
			if ("machine" in request && !("target" in request))
				throw new Error(
					"machine requires target for command discovery; omit both for this session",
				);
			return request;
		}
		throw new Error(
			"action is required." +
				("target" in request && ("message" in request || "task" in request)
					? ' To send a message or task, use action: "send".'
					: "") +
				" {}→actions+args.",
		);
	}
	const action = request["action"];
	if (typeof action !== "string" || !Object.hasOwn(ACTION_FIELDS, action)) {
		throw new Error("Unknown agents action; {}→actions+args");
	}
	const fields = ACTION_FIELDS[action as (typeof ACTIONS)[number]];
	const unknown = Object.keys(request).filter((key) => !fields.has(key));
	if (unknown.length > 0) {
		throw new Error(
			`Unknown ${action} args: ${unknown.join(", ")}; {}→actions+args`,
		);
	}
	if (action === "send") {
		if ("message" in request === "task" in request)
			throw new Error("send requires exactly one of message or task");
		if ("wait" in request && !("task" in request))
			throw new Error("wait requires task");
	}
	if (action === "watch" && typeof request["enabled"] !== "boolean")
		throw new Error("watch requires enabled: true or false");
	if (
		action === "sharing" &&
		(!SHARING_OPERATIONS.some(
			(operation) => operation === request["operation"],
		) ||
			!SHARING_SCOPES.some((scope) => scope === request["scope"]))
	)
		throw new Error(
			"sharing requires operation: attach or detach, and scope: context, board or both",
		);
	if (action === "reply") {
		for (const field of ["extension", "id", "target"]) {
			if (typeof request[field] !== "string" || !request[field].trim())
				throw new Error(`${field} is required for reply`);
		}
		if (typeof request["message"] !== "string")
			throw new Error("message is required for reply");
	}
	if (
		action === "read" &&
		"source" in request &&
		!READ_SOURCES.some((source) => source === request["source"])
	) {
		throw new Error(`read source must be one of: ${READ_SOURCES.join(", ")}`);
	}
	if (!checkAgentsRequest(request)) {
		throw new Error(`invalid ${action} request; {}→actions+args`);
	}
	return request as AgentsParams;
}

export function isBlockingAgentsCall(input: unknown): boolean {
	try {
		const value = parseAgentsRequest(input);
		if (value.action === "spawn")
			return shouldBlockAgentSpawn(
				loadAgentProfileBlocking(
					requiredAgentField(value.agent_type, "agent_type"),
				),
				value.blocking,
			);
		return value.action === "send" && value.wait === true;
	} catch {
		return false;
	}
}

export function shouldBlockAgentSpawn(
	profileBlocking: boolean | undefined,
	blocking: boolean | undefined,
): boolean {
	return profileBlocking ?? blocking ?? false;
}
