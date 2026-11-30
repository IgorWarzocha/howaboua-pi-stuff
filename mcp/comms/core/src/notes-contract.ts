import {
	compile,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-schema";

export const NOTES_ACTIONS = [
	"list",
	"read",
	"search",
	"write",
	"append",
	"delete",
] as const;

export const NOTES_MUTATIONS = new Set<NotesAction>([
	"write",
	"append",
	"delete",
]);

export const NotesParameters = obj(
	{ action: opt({ ...oneOf(NOTES_ACTIONS), type: "string" }) },
	{ open: true },
);
export const NotesNestedParameters = obj(
	{ action: opt({ ...oneOf(NOTES_ACTIONS), type: "string" }) },
	{ open: true },
);

const optStr = opt(str());
const Request = obj(
	{
		action: { ...oneOf(NOTES_ACTIONS), type: "string" },
		path: optStr,
		query: optStr,
		content: optStr,
		agent: optStr,
		cursor: optStr,
	},
	{ open: false },
);

export type NotesParams = Static<typeof Request>;
export type NotesAction = NotesParams["action"];

const fields: Record<NotesAction, readonly string[]> = {
	list: ["agent", "cursor"],
	read: ["path", "agent", "cursor"],
	search: ["query", "agent", "cursor"],
	write: ["path", "content"],
	append: ["path", "content"],
	delete: ["path"],
};

const requiredFields: Partial<Record<NotesAction, readonly string[]>> = {
	read: ["path"],
	search: ["query"],
	write: ["path", "content"],
	append: ["path", "content"],
	delete: ["path"],
};

const requestValidator = compile(Request);

export function notesActionHelp(action: NotesAction): string {
	return fields[action]
		.map(
			(field) =>
				`${field}${requiredFields[action]?.includes(field) ? "" : "?"}`,
		)
		.join(" ");
}

export function parseNotesRequest(
	value: unknown,
): (NotesParams & { action: NotesAction }) | { action?: never } {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Expected a notes action object; {}→actions+args");
	const keys = Object.keys(value);
	if (!keys.length) return {};
	if (!("action" in value))
		throw new Error(
			`Missing notes action. Actions: ${NOTES_ACTIONS.join(", ")}; {}→actions+args`,
		);
	const inputAction = (value as Record<string, unknown>)["action"];
	if (typeof inputAction !== "string")
		throw new Error("Notes action must be a string; {}→actions+args");
	const action = NOTES_ACTIONS.find((candidate) => candidate === inputAction);
	if (!action)
		throw new Error(
			`Unknown notes action ${JSON.stringify(inputAction)}. Actions: ${NOTES_ACTIONS.join(", ")}`,
		);
	const unexpected = keys.find(
		(field) => field !== "action" && !fields[action].includes(field),
	);
	if (unexpected !== undefined)
		throw new Error(
			`${action} does not accept ${JSON.stringify(unexpected)}. Args: ${notesActionHelp(action)}`,
		);
	const validated = requestValidator.validate(value);
	if (!validated.ok) {
		const issue = validated.errors[0];
		const detail = issue
			? `${action} ${issue.path.slice(1)}: ${issue.message}`
			: `Invalid ${action} args`;
		throw new Error(`${detail}. Args: ${notesActionHelp(action)}`);
	}
	const request = { ...validated.value, action };
	for (const field of requiredFields[request.action] ?? []) {
		if (request[field as keyof typeof request] === undefined)
			throw new Error(
				`${request.action} requires ${field}. Args: ${notesActionHelp(request.action)}`,
			);
	}
	if (request.action === "search" && !request.query?.trim())
		throw new Error("search query must be nonblank");
	return request;
}

export const notesHelp = {
	actions: Object.fromEntries(
		NOTES_ACTIONS.map((action) => [action, notesActionHelp(action)]),
	),
	rules: {
		ownership:
			"write, append, delete target own namespace. Omit leading / or pass your /<session>/notes/<path>.",
		read: "Whole note. Pass /<agent>/notes/<path> or relative path + agent?. has_more → next_cursor.",
		list_search:
			'Omit agent → all readable. agent="me" or "/<id>" filters. search is case-insensitive.',
	},
};

export function serializeNotesToolResult(value: unknown): string {
	return JSON.stringify(value);
}
