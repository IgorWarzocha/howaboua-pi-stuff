import {
	normalizeRelativeNotePath,
	parseCanonicalNotePath,
} from "@howaboua/agent-comms-core/notes-store";
import {
	assertCursorKeys,
	BROWSE_PAGE_LIMIT,
	decodeCursor,
	encodeCursor,
	packPage,
	readCursorInt,
	sliceCharsToFitBytes,
} from "@howaboua/agent-comms-core/paging";
import {
	MAX_BROWSE_BYTES,
	MAX_READ_BYTES,
} from "@howaboua/agent-comms-core/response";
import { caseFold } from "unicode-case-folding";
import { minuteTimestamp } from "../timestamps.js";
import type { NoteRevision } from "./store.js";

const SNIPPET_RADIUS = 80;
const MAX_SNIPPETS = 3;

export function canonicalPath(
	path: unknown,
	agent: string,
	required = true,
): string {
	if (path === undefined || path === null || path === "") {
		if (required) throw new Error("Note file path is required");
		return "";
	}
	if (typeof path !== "string")
		throw new Error(
			required ? "Note file path is required" : "Note prefix must be a string",
		);
	if (path.startsWith("/")) {
		const parsed = parseCanonicalNotePath(path);
		if (!parsed || parsed.agent !== agent)
			throw new Error(
				"Notes can only be accessed inside your own session namespace unless reading another session; pass a relative path for own writes",
			);
		return parsed.relPath;
	}
	return normalizeRelativeNotePath(path);
}

export function normalizeNoteParams(
	params: Record<string, unknown>,
	agent: string,
): Record<string, unknown> {
	const result = { ...params };
	const action = String(result["action"] ?? "");
	const requirePath = [
		"read",
		"read_file",
		"write",
		"write_file",
		"append",
		"append_to_file",
		"delete",
		"delete_file",
	].includes(action);
	if (result["path"] !== undefined) {
		result["path"] = canonicalPath(result["path"], agent, requirePath);
	}
	if (result["prefix"] !== undefined) {
		const raw = String(result["prefix"]);
		result["prefix"] =
			raw === `${agent}/notes` ? "" : canonicalPath(raw, agent, false);
	}
	if (result["path_prefix"] !== undefined) {
		const raw = String(result["path_prefix"]);
		result["path_prefix"] =
			raw === `${agent}/notes` ? "" : canonicalPath(raw, agent, false);
	}
	return result;
}

function buildSnippets(
	content: string,
	foldedQuery: string,
): { match_count: number; snippets: string[] } {
	const foldedContent = caseFold(content);
	let count = 0;
	let pos = 0;
	const snippets: string[] = [];
	const sameLength = foldedContent.length === content.length;
	while (true) {
		const idx = foldedContent.indexOf(foldedQuery, pos);
		if (idx === -1) break;
		count++;
		if (snippets.length < MAX_SNIPPETS && sameLength) {
			const start = Math.max(0, idx - SNIPPET_RADIUS);
			const end = Math.min(
				content.length,
				idx + foldedQuery.length + SNIPPET_RADIUS,
			);
			snippets.push(
				`${start > 0 ? "…" : ""}${content.slice(start, end).replace(/\s+/g, " ").trim()}${end < content.length ? "…" : ""}`,
			);
		}
		pos = idx + Math.max(1, foldedQuery.length);
	}
	if (count > 0 && snippets.length === 0) {
		const collapsed = content.replace(/\s+/g, " ").trim();
		snippets.push(
			collapsed.length > SNIPPET_RADIUS * 2
				? `${collapsed.slice(0, SNIPPET_RADIUS * 2)}…`
				: collapsed,
		);
	}
	return { match_count: count, snippets };
}

function offsetCursor(raw: unknown, max: number, key: "i" | "o"): number {
	if (raw === undefined) return 0;
	if (typeof raw !== "string") throw new Error("Invalid notes cursor");
	const decoded = decodeCursor(raw);
	assertCursorKeys(decoded, [key]);
	const value = readCursorInt(decoded, key, 0);
	if (value === undefined || value > max)
		throw new Error("Invalid notes cursor");
	return value;
}

export function readNotes(
	notes: ReadonlyMap<string, NoteRevision>,
	params: Record<string, unknown>,
	agent: string,
): Record<string, unknown> {
	const action = String(params["action"] ?? "");
	const root = `${agent}/notes/`;
	if (action === "read_file" || action === "read") {
		const path = params["path"] as string;
		const note = notes.get(path);
		if (!note) throw new Error(`Note not found: ${root}${path}`);
		const chars = Array.from(note.text);
		const start = offsetCursor(params["cursor"], chars.length, "o");
		const updatedAt = minuteTimestamp(note.updatedAt);
		const shellBytes = Buffer.byteLength(
			JSON.stringify({
				path: `${root}${note.path}`,
				agent,
				updated_at: updatedAt,
				content: "",
				has_more: true,
				next_cursor: encodeCursor({ o: chars.length }),
			}),
		);
		const sliced = sliceCharsToFitBytes(
			chars,
			start,
			Math.max(512, MAX_READ_BYTES - shellBytes - 64),
		);
		const hasMore = sliced.nextOffset < chars.length;
		return {
			path: `${root}${note.path}`,
			agent,
			updated_at: updatedAt,
			content: sliced.text,
			has_more: hasMore,
			...(hasMore
				? { next_cursor: encodeCursor({ o: sliced.nextOffset }) }
				: {}),
		};
	}

	if (action === "list_files_by_prefix" || action === "list") {
		const prefix = String(params["prefix"] ?? "");
		const all = [...notes.values()]
			.filter((note) => note.path.startsWith(prefix))
			.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path))
			.map((note) => ({
				path: `${root}${note.path}`,
				agent,
				updated_at: minuteTimestamp(note.updatedAt),
				bytes: Buffer.byteLength(note.text, "utf8"),
			}));
		const start = offsetCursor(params["cursor"], all.length, "i");
		const page = all.slice(start, start + BROWSE_PAGE_LIMIT + 1);
		const packed = packPage(
			page.slice(0, BROWSE_PAGE_LIMIT),
			BROWSE_PAGE_LIMIT,
			page.length > BROWSE_PAGE_LIMIT,
			MAX_BROWSE_BYTES,
			(returnedCount) => ({ i: start + returnedCount }),
		);
		return {
			results: packed.results,
			has_more: Boolean(packed.has_more),
			...(packed.next_cursor ? { next_cursor: packed.next_cursor } : {}),
		};
	}

	if (action !== "search_contents" && action !== "search")
		throw new Error("notes requires a supported action");

	const query = params["query"];
	if (typeof query !== "string" || !query.trim())
		throw new Error("notes search requires nonblank query");
	const foldedQuery = caseFold(query.trim());
	const prefix = String(params["path_prefix"] ?? "");
	const sorted = [...notes.values()]
		.filter((note) => note.path.startsWith(prefix))
		.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
	const hits = [];
	for (const note of sorted) {
		const canonical = `${root}${note.path}`;
		const contentHit = buildSnippets(note.text, foldedQuery);
		const pathMatch = caseFold(canonical).includes(foldedQuery);
		if (contentHit.match_count === 0 && !pathMatch) continue;
		hits.push({
			path: canonical,
			agent,
			updated_at: minuteTimestamp(note.updatedAt),
			bytes: Buffer.byteLength(note.text, "utf8"),
			match_count: contentHit.match_count + (pathMatch ? 1 : 0),
			snippets: contentHit.snippets,
		});
	}
	const start = offsetCursor(params["cursor"], hits.length, "i");
	const page = hits.slice(start, start + BROWSE_PAGE_LIMIT + 1);
	const packed = packPage(
		page.slice(0, BROWSE_PAGE_LIMIT),
		BROWSE_PAGE_LIMIT,
		page.length > BROWSE_PAGE_LIMIT,
		MAX_BROWSE_BYTES,
		(returnedCount) => ({ i: start + returnedCount }),
	);
	return {
		results: packed.results,
		has_more: Boolean(packed.has_more),
		...(packed.next_cursor ? { next_cursor: packed.next_cursor } : {}),
	};
}
