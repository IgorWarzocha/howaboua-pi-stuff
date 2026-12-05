import { caseFold } from "unicode-case-folding";
import { agentPath, type BoardParams } from "./contract.ts";
import {
	assertCursorKeys,
	BROWSE_PAGE_LIMIT,
	compactPreview,
	decodeCursor,
	type PostRecord,
	PREVIEW_CHARS,
	packPage,
	readCursorInt,
} from "./paging.ts";
import { MAX_BROWSE_BYTES } from "./response.ts";
import type { BoardStore } from "./store.ts";
import { summaryPreview } from "./summaries.ts";

/** Summaries replace their source posts, never supplement them in default search. */
export function searchBoard(
	store: BoardStore,
	board: string,
	params: BoardParams,
) {
	const cursor = decodeCursor(params.cursor);
	assertCursorKeys(cursor, ["offset"]);
	const offset = readCursorInt(cursor, "offset", 0) ?? 0;
	const summarized = store.summaries.available && !params.full;
	const clauses = ["board_id=?"];
	const args: (string | number)[] = [board];
	if (params.channel !== undefined) {
		clauses.push("channel_name=?");
		args.push(params.channel);
	}
	if (params.author !== undefined) {
		clauses.push(`(author IN (SELECT value FROM json_each(?)) OR (kind='summary' AND EXISTS (
			SELECT 1 FROM posts a WHERE a.board_id=c.board_id AND a.root=c.thread_id AND a.author IN (SELECT value FROM json_each(?)))))`);
		const authors = JSON.stringify(
			store.agentIdentities(agentPath(params.author, "/root")),
		);
		args.push(authors, authors);
	}
	if (params.query !== undefined) {
		clauses.push("instr(body_search,?)>0");
		args.push(caseFold(params.query));
	}
	const rows = store.all<
		| (PostRecord & { kind: "post" })
		| (Omit<PostRecord, "author"> & { kind: "summary"; author: null })
	>(
		`WITH candidates AS (
			SELECT p.board_id,p.id AS message_id,p.channel AS channel_name,p.author,p.root AS thread_id,
			p.created_at,p.text,p.body_search,p.seq,'post' AS kind FROM posts p
			${summarized ? "WHERE NOT EXISTS (SELECT 1 FROM thread_summaries s WHERE s.board_id=p.board_id AND s.thread_id=p.root)" : ""}
			${
				summarized
					? `UNION ALL
			SELECT s.board_id,p.id,p.channel,NULL,s.thread_id,p.created_at,s.text,s.body_search,p.seq,'summary'
			FROM thread_summaries s JOIN posts p ON p.board_id=s.board_id AND p.id=s.through_message_id`
					: ""
			}
		) SELECT * FROM candidates c WHERE ${clauses.join(" AND ")}
		ORDER BY seq DESC LIMIT ? OFFSET ?`,
		...args,
		BROWSE_PAGE_LIMIT + 1,
		offset,
	);
	const items = rows.slice(0, BROWSE_PAGE_LIMIT).map((row) => {
		const status = store.publicThreadStatus(board, row.thread_id);
		if (row.kind === "summary") {
			const summary = store.summaries.get(board, row.thread_id);
			if (!summary)
				throw new Error(
					"Thread summary is no longer available; repeat the search",
				);
			return {
				kind: "summary",
				thread_id: row.thread_id,
				channel_name: row.channel_name,
				...status,
				summary: summaryPreview(summary, PREVIEW_CHARS),
			};
		}
		// Do not expose SQL-only columns as post metadata.
		const post: PostRecord = {
			message_id: row.message_id,
			channel_name: row.channel_name,
			author: row.author,
			thread_id: row.thread_id,
			created_at: row.created_at,
			text: row.text,
		};
		return { kind: "post", ...compactPreview(post, PREVIEW_CHARS), ...status };
	});
	return packPage(
		items,
		BROWSE_PAGE_LIMIT,
		rows.length > BROWSE_PAGE_LIMIT,
		MAX_BROWSE_BYTES,
		(returned) => ({ offset: offset + returned }),
	);
}
