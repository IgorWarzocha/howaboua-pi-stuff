import type { LookupQuery } from "./bridge.js";

const INTERNAL_TO_PUBLIC: Record<
	LookupQuery["namespace"],
	Record<string, string>
> = {
	notes: {
		list_files_by_prefix: "list",
		read_file: "read",
		search_contents: "search",
		write_file: "write",
		append_to_file: "append",
		delete_file: "delete",
	},
	history: {
		list_windows: "list",
		list_items: "list",
		read_item: "read",
		search_contents: "search",
	},
};

const PUBLIC_TO_INTERNAL_NOTES: Record<string, string> = {
	list: "list_files_by_prefix",
	read: "read_file",
	search: "search_contents",
	write: "write_file",
	append: "append_to_file",
	delete: "delete_file",
};

function alias(params: Record<string, unknown>, from: string, to: string) {
	if (!(from in params)) return;
	if (to in params && params[to] !== params[from])
		throw new Error(`Conflicting ${to} and ${from}; supply only ${to}`);
	params[to] = params[from];
	delete params[from];
}

function agentFromPrefix(value: unknown): string | undefined {
	if (typeof value !== "string" || !value.startsWith("/")) return undefined;
	const idx = value.indexOf("/notes");
	if (idx > 0 && (value.length === idx + 6 || value[idx + 6] === "/"))
		return value.slice(0, idx);
	return undefined;
}

/** Accept internal routing/alias spellings while normalizing to the clean public contract. */
export function normalizeQueryInput(
	namespace: LookupQuery["namespace"],
	input: unknown,
): Record<string, unknown> {
	if (input === undefined) return {};
	if (typeof input === "string") {
		try {
			input = JSON.parse(input);
		} catch {
			throw new Error(
				"Supply an action object or valid JSON object; {}→actions+args",
			);
		}
	}
	if (!input || typeof input !== "object" || Array.isArray(input))
		throw new Error("Supply an action object; {}→actions+args");
	const params = { ...input } as Record<string, unknown>;
	if (
		namespace === "history" &&
		params["action"] === undefined &&
		"query" in params
	)
		params["action"] = "search";
	if (params["action"] === undefined) return params;

	const rawAction = String(params["action"]);
	if (
		namespace === "history" &&
		rawAction === "list_windows" &&
		!("of" in params)
	)
		params["of"] = "windows";
	const action = INTERNAL_TO_PUBLIC[namespace][rawAction] ?? rawAction;
	params["action"] = action;

	if (namespace === "notes") {
		if (action === "write" || action === "append") {
			alias(params, "text", "content");
			alias(params, "body", "content");
		}
		if (action === "list" || action === "search") {
			const prefixVal = params["prefix"] ?? params["path_prefix"];
			const extractedAgent = agentFromPrefix(prefixVal);
			if (extractedAgent && params["agent"] === undefined)
				params["agent"] = extractedAgent;
			delete params["prefix"];
			delete params["path_prefix"];
		}
	} else {
		alias(params, "agent_name", "agent");
		alias(params, "window", "window_id");
	}
	return params;
}

/** Keep shared-context / Pi Shepherdr wire action names unchanged. */
export function internalQueryArguments(
	namespace: LookupQuery["namespace"],
	input: Record<string, unknown>,
): Record<string, unknown> {
	const params = { ...input };
	const action = String(params["action"] ?? "");
	if (namespace === "notes") {
		params["action"] = PUBLIC_TO_INTERNAL_NOTES[action] ?? action;
		if (
			action === "read" &&
			typeof params["path"] === "string" &&
			!params["path"].startsWith("/") &&
			typeof params["agent"] === "string" &&
			params["agent"].startsWith("/")
		) {
			params["path"] = `${params["agent"]}/notes/${params["path"]}`;
		}
		if (
			(action === "list" || action === "search") &&
			typeof params["agent"] === "string" &&
			params["agent"].startsWith("/")
		) {
			params[action === "list" ? "prefix" : "path_prefix"] =
				`${params["agent"]}/notes`;
		}
		return params;
	}
	if (action === "list") {
		params["action"] =
			params["of"] === "windows" ? "list_windows" : "list_items";
		delete params["of"];
	} else if (action === "read") {
		params["action"] = "read_item";
	} else if (action === "search") {
		params["action"] = "search_contents";
	}
	if ("agent" in params && params["agent_name"] === undefined) {
		params["agent_name"] = params["agent"];
		delete params["agent"];
	}
	return params;
}

export function isNoteSave(input: unknown): boolean {
	try {
		if (typeof input === "string") input = JSON.parse(input);
		if (!input || typeof input !== "object" || !("action" in input))
			return false;
		return ["write", "append", "write_file", "append_to_file"].includes(
			String(input.action),
		);
	} catch {
		return false;
	}
}
