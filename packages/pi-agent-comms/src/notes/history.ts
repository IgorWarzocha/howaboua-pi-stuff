import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
	assertCursorKeys,
	BROWSE_PAGE_LIMIT,
	decodeCursor,
	packPage,
	readCursorInt,
} from "@howaboua/agent-comms-core/paging";
import { MAX_BROWSE_BYTES } from "@howaboua/agent-comms-core/response";
import { caseFold } from "unicode-case-folding";
import type { HistorySearch } from "./history-search.js";
import { historyWindows } from "./history-windows.js";

const PREVIEW_CHARS = 1000;

export async function indexHistory(
	entries: readonly SessionEntry[],
	sessionId: string,
	search: HistorySearch,
	allEntries: readonly SessionEntry[] = entries,
): Promise<void> {
	if (!search.isEnabled(sessionId)) return;
	const { windows, retired, indexItems } = await historyWindows(
		entries,
		sessionId,
		allEntries,
	);
	const items = [...windows.values()].flat();
	await search.index(
		sessionId,
		items
			.filter((item) => retired.has(item.item_id))
			.flatMap((item) => indexItems.get(item) ?? []),
		undefined,
		items
			.filter((item) => !retired.has(item.item_id) || !indexItems.has(item))
			.map((item) => item.item_id),
	);
}

function readIntCursor(
	raw: unknown,
	key: "i" | "o" | "w",
	max?: number,
): number {
	if (raw === undefined) return 0;
	if (typeof raw !== "string") throw new Error("Invalid history cursor");
	const decoded = decodeCursor(raw);
	assertCursorKeys(decoded, [key]);
	const value = readCursorInt(decoded, key, 0);
	if (value === undefined || (max !== undefined && value > max))
		throw new Error("Invalid history cursor");
	return value;
}

export async function useHistory(
	entries: readonly SessionEntry[],
	params: Record<string, unknown>,
	sessionId: string,
	search: HistorySearch,
	allEntries: readonly SessionEntry[] = entries,
	signal?: AbortSignal,
	liveAccess = false,
): Promise<Record<string, unknown>> {
	signal?.throwIfAborted();
	const { windows, retired, indexItems } = await historyWindows(
		entries,
		sessionId,
		allEntries,
		signal,
	);
	const action = params["action"];

	if (action === "list_windows") {
		let values = [...windows].filter(([, items]) => items.length);
		if (params["recent_first"] === true) values = values.reverse();
		const mapped = values.map(([id, items]) => ({
			window_id: id,
			item_count: items.length,
		}));
		const start = readIntCursor(params["cursor"], "w", mapped.length);
		const page = mapped.slice(start, start + BROWSE_PAGE_LIMIT + 1);
		const packed = packPage(
			page.slice(0, BROWSE_PAGE_LIMIT),
			BROWSE_PAGE_LIMIT,
			page.length > BROWSE_PAGE_LIMIT,
			MAX_BROWSE_BYTES,
			(returnedCount) => ({ w: start + returnedCount }),
		);
		return {
			windows: packed.results,
			has_more: Boolean(packed.has_more),
			...(packed.next_cursor ? { next_cursor: packed.next_cursor } : {}),
		};
	}

	if (action === "read_item") {
		const itemId = params["item_id"];
		if (typeof itemId !== "string" || !itemId)
			throw new Error("history read requires item_id as a string");
		const windowId = params["window_id"];
		let item;
		if (typeof windowId === "string" && windowId) {
			const items =
				windows.get(windowId) ??
				(windowId === `session:${sessionId}`
					? windows.values().next().value
					: undefined);
			item = items?.find((candidate) => candidate.item_id === itemId);
		} else {
			for (const items of [...windows.values()].reverse()) {
				item = items.find((candidate) => candidate.item_id === itemId);
				if (item) break;
			}
		}
		if (!item) return { item: null };
		const { render: _, ...metadata } = item;
		const offset = readIntCursor(params["cursor"], "o");
		return {
			item: {
				...metadata,
				...search.pages.read(item, offset),
			},
		};
	}

	if (action !== "list_items" && action !== "search_contents")
		throw new Error("Unknown history action");
	if (
		action === "search_contents" &&
		(typeof params["query"] !== "string" || !params["query"].trim())
	)
		throw new Error("history search requires a nonblank query");

	let items = [...windows.values()]
		.flat()
		.filter(
			(item) =>
				(!params["window_id"] || item.window_id === params["window_id"]) &&
				(!params["role"] || item.role === params["role"]) &&
				(!params["tool_name"] || item.tool_name === params["tool_name"]),
		);
	const ranked =
		search.isEnabled(sessionId) &&
		!liveAccess &&
		!params["agent_name"] &&
		(!params["role"] ||
			params["role"] === "user" ||
			params["role"] === "assistant") &&
		!params["tool_name"] &&
		(!params["window_id"] || items.every((item) => retired.has(item.item_id)));

	if (action === "search_contents" && ranked) {
		const canonical = new Map(items.map((item) => [item.item_id, item]));
		const matches = await search.search(
			sessionId,
			items
				.filter((item) => retired.has(item.item_id))
				.flatMap((item) => indexItems.get(item) ?? []),
			String(params["query"]),
			Math.max(BROWSE_PAGE_LIMIT, items.length),
			params["recent_first"] === true,
			signal,
		);
		items = matches.map((item) => canonical.get(item.item_id)!);
	} else {
		if (action === "search_contents") {
			const foldedQuery = caseFold(String(params["query"]).trim());
			items = items.filter((item) =>
				caseFold(item.render()).includes(foldedQuery),
			);
		}
		if (params["recent_first"] === true) items = items.reverse();
	}

	const start = readIntCursor(params["cursor"], "i", items.length);
	const windowSlice = items.slice(start, start + BROWSE_PAGE_LIMIT + 1);
	const previews = windowSlice.slice(0, BROWSE_PAGE_LIMIT).map((item) => {
		const { render, ...metadata } = item;
		const content = render();
		return {
			...metadata,
			preview:
				content.length > PREVIEW_CHARS
					? `${content.slice(0, PREVIEW_CHARS)}…`
					: content,
			content_chars: content.length,
		};
	});
	const packed = packPage(
		previews,
		BROWSE_PAGE_LIMIT,
		windowSlice.length > BROWSE_PAGE_LIMIT,
		MAX_BROWSE_BYTES,
		(returnedCount) => ({ i: start + returnedCount }),
	);
	return {
		results: packed.results,
		has_more: Boolean(packed.has_more),
		...(packed.next_cursor ? { next_cursor: packed.next_cursor } : {}),
	};
}
