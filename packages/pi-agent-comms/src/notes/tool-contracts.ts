import type { AgentToolResult } from "@earendil-works/pi-coding-agent";
import {
	NOTES_ACTIONS,
	NotesNestedParameters,
	NotesParameters,
	notesHelp,
	parseNotesRequest,
} from "@howaboua/agent-comms-core/notes-contract";
import {
	bool,
	compile,
	obj,
	oneOf,
	opt,
	type Schema,
	str,
	type Validator,
} from "@earendil-works/pi-schema";
import type { LookupQuery } from "./bridge.js";
import { noteResult } from "./note-result.js";
import { internalQueryArguments, normalizeQueryInput } from "./query-input.js";

const HISTORY_ACTIONS = ["list", "read", "search"] as const;
const HISTORY_LIST_KINDS = ["items", "windows"] as const;
const HISTORY_ROLES = ["user", "assistant", "tool", "developer"] as const;

export const NOTES_USAGE = "tools.notes()";
export const HISTORY_USAGE = "tools.history()";
export const NOTES_DESCRIPTION =
	"Session notes across compactions and peers. {}→actions+args";
export const NOTES_ROUTING_GUIDELINE =
	"notes: Virtual paths only; save scratchpads, plans, findings. Never store repo deliverables.";
export const NEW_CONTEXT_DESCRIPTION =
	"Start fresh context window. Write or append notes first if preserving active work.";

export const NOTES_SCHEMA = NotesParameters;
export const NOTES_NESTED_SCHEMA = NotesNestedParameters;

export const HISTORY_SCHEMA = obj(
	{ action: opt({ ...oneOf(HISTORY_ACTIONS), type: "string" }) },
	{ open: true },
);

const HISTORY_VALIDATION_SCHEMA = obj(
	{
		action: opt({ ...oneOf(HISTORY_ACTIONS), type: "string" }),
		of: opt({ ...oneOf(HISTORY_LIST_KINDS), type: "string" }),
		item_id: opt(str()),
		window_id: opt(str()),
		query: opt(str()),
		role: opt({ ...oneOf(HISTORY_ROLES), type: "string" }),
		tool_name: opt(str()),
		agent: opt(str()),
		recent_first: opt(bool()),
		cursor: opt(str()),
	},
	{ open: false },
);

const NEW_CONTEXT_SCHEMA = obj(
	{
		resume: opt(bool()),
		role: opt(
			str({
				minLength: 1,
				description: "Configured role ID, not an agent name or handoff text",
			}),
		),
	},
	{ open: false },
);

const newContextSchemaValidator = compile(NEW_CONTEXT_SCHEMA);

export function newContextSchema(
	roleIds: string[],
	taskCompletionRollover = false,
) {
	return obj(
		{
			...(roleIds.length
				? {
						role: opt({
							...oneOf(roleIds),
							type: "string",
							description: "Your next role in this session",
						}),
					}
				: {}),
			...(taskCompletionRollover
				? {
						resume: opt(
							bool({
								default: true,
								description:
									"False: task complete; finish reply, then wait in fresh context. True: continue immediately",
							}),
						),
					}
				: {}),
		},
		{ open: false },
	);
}

export function prepareNewContextArguments(input: unknown) {
	const args = input ?? {};
	if (!newContextSchemaValidator.check(args))
		throw new Error(
			"Use {} or set role to a configured ID. If available, resume must be boolean.",
		);
	return args;
}

const HISTORY_FIELDS: Record<
	(typeof HISTORY_ACTIONS)[number],
	readonly string[]
> = {
	list: [
		"of",
		"window_id",
		"role",
		"tool_name",
		"agent",
		"recent_first",
		"cursor",
	],
	read: ["item_id", "window_id", "agent", "cursor"],
	search: [
		"query",
		"window_id",
		"role",
		"tool_name",
		"agent",
		"recent_first",
		"cursor",
	],
};

const historyFieldChoices: Record<string, readonly string[]> = {
	of: HISTORY_LIST_KINDS,
	role: HISTORY_ROLES,
};

function historyActionHelp(action: (typeof HISTORY_ACTIONS)[number]): string {
	const req =
		action === "read" ? ["item_id"] : action === "search" ? ["query"] : [];
	return HISTORY_FIELDS[action]
		.map((field) => {
			const choices = historyFieldChoices[field];
			const label = choices ? `${field}=${choices.join("|")}` : field;
			return `${label}${req.includes(field) ? "" : "?"}`;
		})
		.join(" ");
}

const HISTORY_VALIDATORS: Record<string, Validator> = Object.fromEntries(
	Object.entries(
		HISTORY_VALIDATION_SCHEMA["properties"] as Record<string, Schema>,
	).map(([field, property]) => [field, compile(property)]),
);

function validateHistoryParams(params: Record<string, unknown>): void {
	const keys = Object.keys(params);
	if (!keys.length) return;
	const action = HISTORY_ACTIONS.find((a) => a === params["action"]);
	if (!action)
		throw new Error(
			`Supply a supported history action (${HISTORY_ACTIONS.join(", ")}); {}→actions+args`,
		);
	const allowed = HISTORY_FIELDS[action];
	const unexpected = keys.find(
		(key) => key !== "action" && !allowed.includes(key),
	);
	if (unexpected !== undefined)
		throw new Error(
			`history ${action} does not accept ${unexpected}. Args: ${historyActionHelp(action)}`,
		);
	for (const [field, value] of Object.entries(params)) {
		const validator = HISTORY_VALIDATORS[field];
		if (!validator || !validator.check(value))
			throw new Error(
				`Invalid history ${field}. Args: ${historyActionHelp(action)}`,
			);
	}
	if (
		action === "read" &&
		(!params["item_id"] || typeof params["item_id"] !== "string")
	)
		throw new Error(
			`history read requires item_id. Args: ${historyActionHelp("read")}`,
		);
	if (
		action === "search" &&
		(typeof params["query"] !== "string" || !params["query"].trim())
	)
		throw new Error(
			`history search requires nonblank query. Args: ${historyActionHelp("search")}`,
		);
}

export function queryArguments(
	namespace: LookupQuery["namespace"],
	input: unknown,
): Record<string, unknown> {
	const normalized = normalizeQueryInput(namespace, input);
	if (!Object.keys(normalized).length)
		throw new Error(
			`Missing ${namespace} action. Actions: ${(namespace === "notes" ? NOTES_ACTIONS : HISTORY_ACTIONS).join(", ")}; {}→actions+args`,
		);
	if (namespace === "notes") parseNotesRequest(normalized);
	else validateHistoryParams(normalized);
	return internalQueryArguments(namespace, normalized);
}

export function result(payload: unknown): AgentToolResult<unknown> {
	return {
		content: [{ type: "text", text: JSON.stringify(payload) }],
		details: {},
	};
}

export function queryHelp(
	namespace: LookupQuery["namespace"],
	input: unknown,
): AgentToolResult<unknown> | undefined {
	if (
		input &&
		typeof input === "object" &&
		!Array.isArray(input) &&
		!Object.keys(input).length
	) {
		if (namespace === "notes") {
			return noteResult({
				actions: notesHelp.actions,
				rules: notesHelp.rules,
			});
		}
		return result({
			actions: Object.fromEntries(
				HISTORY_ACTIONS.map((action) => [action, historyActionHelp(action)]),
			),
			rules: {
				read: "Whole item by default; window_id optional. has_more → pass next_cursor.",
				query: "query alone → search. Copy exact IDs.",
			},
		});
	}
	return undefined;
}

export function prepareNotesArguments(args: unknown) {
	const params = normalizeQueryInput("notes", args);
	if (Object.keys(params).length) parseNotesRequest(params);
	return params;
}

export function prepareHistoryArguments(args: unknown) {
	const params = normalizeQueryInput("history", args);
	validateHistoryParams(params);
	return params;
}
