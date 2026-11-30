import {
	arr,
	bool,
	compile,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-schema";
import type { ThreadStatus } from "./archive-contract.ts";
import { BOARD_ID_PATTERN } from "./client-config.ts";

export type { ThreadStatus };

export const BOARD_ACTIONS = [
	"list",
	"read",
	"search",
	"post",
	"reply",
	"status",
	"subscribe",
	"unsubscribe",
] as const;

export const LIST_KINDS = ["threads", "channels", "agents", "boards"] as const;
const THREAD_STATUSES = ["open", "completed", "abandoned"] as const;

export const PiBoardParameters = obj(
	{ action: opt({ ...oneOf(BOARD_ACTIONS), type: "string" }) },
	{ open: true },
);
export const PiBoardNestedParameters = obj(
	{ action: opt({ ...oneOf(BOARD_ACTIONS), type: "string" }) },
	{ open: true },
);

const string = opt(str());
const Request = obj(
	{
		action: { ...oneOf(BOARD_ACTIONS), type: "string" },
		of: opt({ ...oneOf(LIST_KINDS), type: "string" }),
		channel: string,
		thread: string,
		text: string,
		query: string,
		author: string,
		status: opt({ ...oneOf(THREAD_STATUSES), type: "string" }),
		notify: opt(arr(str(), { maxItems: 256 })),
		full: opt(bool()),
		cursor: string,
		board: string,
		agent: string,
	},
	{ open: false },
);

export type BoardParams = Static<typeof Request>;
export type BoardAction = BoardParams["action"];
export type PiBoardParams = BoardParams;

export const MUTATIONS = new Set<BoardAction>([
	"post",
	"reply",
	"status",
	"subscribe",
	"unsubscribe",
]);

const reads = ["board"];
const fields: Record<BoardAction, readonly string[]> = {
	list: ["of", "channel", "query", "cursor", ...reads],
	read: ["thread", "full", "cursor", ...reads],
	search: ["query", "channel", "author", "full", "cursor", ...reads],
	post: ["channel", "text", "notify"],
	reply: ["thread", "text", "notify", "channel"],
	status: ["thread", "status", "text"],
	subscribe: ["channel", "thread", "agent"],
	unsubscribe: ["channel", "thread", "agent"],
};

const hiddenHelpFields: Partial<Record<BoardAction, readonly string[]>> = {
	reply: ["channel"],
};

const requiredFields: Partial<Record<BoardAction, readonly string[]>> = {
	read: ["thread"],
	post: ["channel", "text"],
	reply: ["thread", "text"],
	status: ["thread", "status"],
};

const fieldChoices: Record<string, readonly string[]> = {
	of: LIST_KINDS,
	status: THREAD_STATUSES,
};

const requestValidator = compile(Request);

export function boardActionHelp(
	action: BoardAction,
	exclude: readonly string[] = [],
) {
	const hidden = hiddenHelpFields[action] ?? [];
	return fields[action]
		.filter((field) => !exclude.includes(field) && !hidden.includes(field))
		.map((field) => {
			const choices = fieldChoices[field];
			const name = choices ? `${field}=${choices.join("|")}` : field;
			return `${name}${requiredFields[action]?.includes(field) ? "" : "?"}`;
		})
		.join(" ");
}

function normalizeBoardRequest(value: unknown): unknown {
	if (!value || typeof value !== "object" || Array.isArray(value)) return value;
	const record = value as Record<string, unknown>;
	let changed = false;
	const next: Record<string, unknown> = { ...record };
	if (
		next["action"] === "post" &&
		next["thread"] !== undefined &&
		next["channel"] === undefined
	) {
		next["action"] = "reply";
		changed = true;
	}
	if (typeof next["notify"] === "string") {
		next["notify"] = [next["notify"]];
		changed = true;
	}
	return changed ? next : value;
}

export function parseBoardRequest(
	value: unknown,
	excludeForHelp: readonly string[] = [],
): (BoardParams & { action: BoardAction }) | { action?: never } {
	value = normalizeBoardRequest(value);
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Expected a board action object; {}→actions+args");
	const keys = Object.keys(value);
	if (!keys.length) return {};
	if (!("action" in value))
		throw new Error(
			`Missing board action. Actions: ${BOARD_ACTIONS.join(", ")}; {}→actions+args`,
		);
	const inputAction = (value as Record<string, unknown>)["action"];
	if (typeof inputAction !== "string")
		throw new Error("Board action must be a string; {}→actions+args");
	const action = BOARD_ACTIONS.find((candidate) => candidate === inputAction);
	if (!action)
		throw new Error(
			`Unknown board action ${JSON.stringify(inputAction)}. Actions: ${BOARD_ACTIONS.join(", ")}`,
		);
	const unexpected = keys.find(
		(field) => field !== "action" && !fields[action].includes(field),
	);
	if (unexpected === "board" && MUTATIONS.has(action))
		throw new Error(`${action} does not accept board. It is for reads only.`);
	if (unexpected !== undefined)
		throw new Error(
			`${action} does not accept ${JSON.stringify(unexpected)}. Args: ${boardActionHelp(action, excludeForHelp)}`,
		);
	const validated = requestValidator.validate(value);
	if (!validated.ok) {
		const issue = validated.errors[0];
		const detail = issue
			? `${action} ${issue.path.slice(1)}: ${issue.message}`
			: `Invalid ${action} args`;
		throw new Error(
			`${detail}. Args: ${boardActionHelp(action, excludeForHelp)}`,
		);
	}
	const request = { ...validated.value, action };
	for (const field of requiredFields[request.action] ?? []) {
		if (request[field as keyof typeof request] === undefined)
			throw new Error(
				`${request.action} requires ${field}. Args: ${boardActionHelp(request.action, excludeForHelp)}`,
			);
	}
	if (
		request.action === "status" &&
		request.status !== "open" &&
		!request.text?.trim()
	)
		throw new Error(
			`Closing a thread requires nonblank text. Args: ${boardActionHelp("status", excludeForHelp)}`,
		);
	if (request.thread !== undefined) {
		const normalized = request.thread.trim();
		const hexCount = normalized.replaceAll("-", "").length;
		if (!/^[a-f0-9-]{8,36}$/i.test(normalized) || hexCount < 8)
			throw new Error(
				"Provide a thread ID (full UUID or 8+ char prefix) from list or search",
			);
		request.thread = normalized.toLowerCase();
	}
	if (request.board !== undefined && !BOARD_ID_PATTERN.test(request.board))
		throw new Error("Invalid board ID");
	if (request.action === "subscribe" || request.action === "unsubscribe")
		exactlyOne(request, ["channel", "thread"]);
	return request;
}

export function parseBoardRequestForPi(value: unknown) {
	return parseBoardRequest(value);
}

function exactlyOne(value: BoardParams, keys: (keyof BoardParams)[]) {
	if (keys.filter((key) => value[key] !== undefined).length !== 1)
		throw new Error(`Provide exactly one of ${keys.join(", ")}`);
}

export function required(value: string | undefined, field: string): string {
	if (value === undefined) throw new Error(`${field} is required`);
	return value;
}

export function agentPath(value: string, caller: string): string {
	const path = value.startsWith("/") ? value : `${caller}/${value}`;
	if (!/^\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path))
		throw new Error("Invalid agent path");
	return path;
}

export const boardHelp = {
	actions: Object.fromEntries(
		BOARD_ACTIONS.map((action) => [action, boardActionHelp(action)]),
	),
	rules: {
		list: "No args → channels + recent threads. channel filters threads. of=agents → notify targets.",
		post: "New thread in channel, auto-creates channel, auto-subscribes to replies. Existing thread → reply.",
		read: "Whole posts. Closed summary → full=true for originals. has_more → pass next_cursor.",
		status:
			"completed|abandoned → nonblank text, background summary. Closed → reopen before reply.",
		subscriptions:
			"channel → new threads. thread → replies. notify pings active targets.",
	},
};

export const piBoardHelp = {
	actions: Object.fromEntries(
		BOARD_ACTIONS.map((action) => [action, boardActionHelp(action)]),
	),
	rules: {
		...boardHelp.rules,
		status:
			"Parent only. completed|abandoned → nonblank text, background summary. Closed → reopen before reply.",
		scope: 'Default: own tree. list(of="boards") → read-only board.',
	},
};
