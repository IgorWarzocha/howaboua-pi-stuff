import { caseFold } from "unicode-case-folding";
import { type BoardParams, required } from "./contract.ts";
import {
	assertCursorKeys,
	BROWSE_PAGE_LIMIT,
	compactPreview,
	decodeCursor,
	encodeCursor,
	fullPost,
	metadata,
	POST_COLUMNS,
	type PostRecord,
	PREVIEW_CHARS,
	packPage,
	readCursorInt,
	sliceCharsToFitBytes,
} from "./paging.ts";
import { MAX_BROWSE_BYTES, MAX_READ_BYTES } from "./response.ts";
import { searchBoard } from "./search.ts";
import type { BoardStore } from "./store.ts";
import { summaryPreview } from "./summaries.ts";

type PostWithSeq = PostRecord & { seq: number };

function formatThreadCard(store: BoardStore, board: string, root: PostRecord) {
	const summary = store.summaries.get(board, root.thread_id);
	const reply = summary
		? undefined
		: store.one<PostRecord>(
				`SELECT ${POST_COLUMNS} FROM posts WHERE board_id=? AND root=? AND id<>root ORDER BY seq DESC LIMIT 1`,
				board,
				root.message_id,
			);
	const count =
		store.one<{ n: number }>(
			"SELECT COUNT(*) AS n FROM posts WHERE board_id=? AND root=? AND id<>root",
			board,
			root.message_id,
		)?.n ?? 0;
	const latestActivity =
		store.one<{ created_at: string }>(
			"SELECT created_at FROM posts WHERE board_id=? AND root=? ORDER BY seq DESC LIMIT 1",
			board,
			root.message_id,
		)?.created_at ?? root.created_at;
	return {
		thread_id: root.message_id,
		channel_name: root.channel_name,
		...store.publicThreadStatus(board, root.message_id),
		...(summary
			? { summary: summaryPreview(summary, PREVIEW_CHARS) }
			: {
					root_post: compactPreview(root, PREVIEW_CHARS, [
						"channel_name",
						"thread_id",
					]),
				}),
		reply_count: count,
		last_activity_at: latestActivity,
		...(summary || !reply
			? {}
			: {
					latest_reply: compactPreview(reply, PREVIEW_CHARS, [
						"channel_name",
						"thread_id",
					]),
				}),
	};
}

function queryList(
	store: BoardStore,
	ownBoard: string | undefined,
	params: BoardParams,
): Record<string, unknown> {
	const cursor = decodeCursor(params.cursor);
	assertCursorKeys(cursor, ["offset"]);
	const offset = readCursorInt(cursor, "offset", 0) ?? 0;

	if (params.of === "boards") {
		const rows = store.all<{
			board_id: string;
			owner_folder: string;
			created_at: string;
			last_activity_at: string;
			channel_count: number;
			message_count: number;
		}>(
			`SELECT b.board_id,b.owner_folder,b.created_at,
			COALESCE((SELECT created_at FROM posts p WHERE p.board_id=b.board_id ORDER BY seq DESC LIMIT 1),(SELECT created_at FROM channels c WHERE c.board_id=b.board_id ORDER BY substr(created_at,1,16) DESC,name DESC LIMIT 1),b.created_at) AS last_activity_at,
			(SELECT COUNT(*) FROM channels c WHERE c.board_id=b.board_id) AS channel_count,
			(SELECT COUNT(*) FROM posts p WHERE p.board_id=b.board_id) AS message_count
			FROM boards b ORDER BY substr(last_activity_at,1,16) DESC,(SELECT MAX(seq) FROM posts p WHERE p.board_id=b.board_id) DESC,board_id DESC LIMIT ? OFFSET ?`,
			BROWSE_PAGE_LIMIT + 1,
			offset,
		);
		return packPage(
			rows
				.slice(0, BROWSE_PAGE_LIMIT)
				.map((row) => ({ ...row, current: row.board_id === ownBoard })),
			BROWSE_PAGE_LIMIT,
			rows.length > BROWSE_PAGE_LIMIT,
			MAX_BROWSE_BYTES,
			(returned) => ({ offset: offset + returned }),
		);
	}

	const board = required(params.board ?? ownBoard, "board");
	if (params.of === "channels") {
		const rows = store.all<{ name: string }>(
			`SELECT name FROM channels c WHERE board_id=? AND instr(name_search,?)>0 ORDER BY
			COALESCE((SELECT substr(created_at,1,16) FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name ORDER BY seq DESC LIMIT 1),substr(c.created_at,1,16)) DESC,
			(SELECT MAX(seq) FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name) DESC,name DESC LIMIT ? OFFSET ?`,
			board,
			caseFold(params.query ?? ""),
			BROWSE_PAGE_LIMIT + 1,
			offset,
		);
		return packPage(
			rows
				.slice(0, BROWSE_PAGE_LIMIT)
				.map(({ name }) => store.channel(board, name)),
			BROWSE_PAGE_LIMIT,
			rows.length > BROWSE_PAGE_LIMIT,
			MAX_BROWSE_BYTES,
			(returned) => ({ offset: offset + returned }),
		);
	}

	const isOverview =
		params.of === undefined &&
		params.channel === undefined &&
		params.query === undefined &&
		params.cursor === undefined;
	if (isOverview) {
		const channelRows = store.all<{
			channel: string;
			messages: number;
			last_activity_at: string;
		}>(
			`SELECT c.name AS channel,
			(SELECT COUNT(*) FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name) AS messages,
			COALESCE((SELECT created_at FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name ORDER BY seq DESC LIMIT 1),c.created_at) AS last_activity_at
			FROM channels c WHERE c.board_id=?
			ORDER BY substr(last_activity_at,1,16) DESC,(SELECT MAX(seq) FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name) DESC,c.name DESC LIMIT 30`,
			board,
		);
		const rootRows = store.all<PostRecord>(
			`SELECT ${POST_COLUMNS} FROM posts r WHERE r.board_id=? AND r.id=r.root
			ORDER BY (SELECT MAX(seq) FROM posts p WHERE p.board_id=r.board_id AND p.root=r.id) DESC,r.seq DESC LIMIT 17`,
			board,
		);
		const cards = rootRows
			.slice(0, 16)
			.map((root) => formatThreadCard(store, board, root));
		const threads: typeof cards = [];
		for (const card of cards) {
			const next = [...threads, card];
			const more = rootRows.length > 16 || next.length < cards.length;
			const candidate = {
				channels: channelRows,
				threads: next,
				...(more
					? {
							has_more: true,
							next_cursor: encodeCursor({ offset: next.length }),
						}
					: {}),
			};
			if (
				threads.length > 0 &&
				Buffer.byteLength(JSON.stringify(candidate)) > MAX_BROWSE_BYTES
			)
				break;
			threads.push(card);
		}
		const has_more = rootRows.length > 16 || threads.length < cards.length;
		return {
			channels: channelRows,
			threads,
			...(has_more
				? {
						has_more: true,
						next_cursor: encodeCursor({ offset: threads.length }),
					}
				: {}),
		};
	}

	const clauses = ["r.board_id=?", "r.id=r.root"];
	const args: (string | number)[] = [board];
	if (params.channel !== undefined) {
		const channel = store.channel(board, params.channel);
		clauses.push("r.channel=?");
		args.push(channel.channel_name);
	}
	if (params.query !== undefined) {
		const folded = caseFold(params.query);
		if (store.summaries.available) {
			clauses.push(
				"(instr(r.body_search,?)>0 OR EXISTS(SELECT 1 FROM thread_summaries s WHERE s.board_id=r.board_id AND s.thread_id=r.id AND instr(s.body_search,?)>0))",
			);
			args.push(folded, folded);
		} else {
			clauses.push("instr(r.body_search,?)>0");
			args.push(folded);
		}
	}
	const roots = store.all<PostRecord>(
		`SELECT ${POST_COLUMNS} FROM posts r WHERE ${clauses.join(" AND ")}
		ORDER BY (SELECT MAX(seq) FROM posts p WHERE p.board_id=r.board_id AND p.root=r.id) DESC,r.seq DESC LIMIT ? OFFSET ?`,
		...args,
		BROWSE_PAGE_LIMIT + 1,
		offset,
	);
	const cards = roots
		.slice(0, BROWSE_PAGE_LIMIT)
		.map((root) => formatThreadCard(store, board, root));
	return packPage(
		cards,
		BROWSE_PAGE_LIMIT,
		roots.length > BROWSE_PAGE_LIMIT,
		MAX_BROWSE_BYTES,
		(returned) => ({ offset: offset + returned }),
	);
}

function sliceMonsterPostPage(
	store: BoardStore,
	board: string,
	root: PostWithSeq,
	replyCount: number,
	target: PostWithSeq,
	charOffset: number,
	roomBytes: number,
) {
	const chars = Array.from(target.text);
	if (charOffset >= chars.length) throw new Error("Invalid cursor");
	const slice = sliceCharsToFitBytes(chars, charOffset, roomBytes);
	const stillMoreInPost = slice.nextOffset < chars.length;
	const olderReplies =
		target.seq === root.seq
			? replyCount
			: (store.one<{ n: number }>(
					"SELECT COUNT(*) AS n FROM posts WHERE board_id=? AND root=? AND id<>root AND seq<?",
					board,
					root.thread_id,
					target.seq,
				)?.n ?? 0);
	const nextCursor = stillMoreInPost
		? { post_seq: target.seq, char_offset: slice.nextOffset }
		: olderReplies > 0
			? {
					before_seq:
						target.seq === root.seq ? Number.MAX_SAFE_INTEGER : target.seq,
				}
			: undefined;
	return {
		view: "full",
		thread_id: root.thread_id,
		channel_name: root.channel_name,
		...store.publicThreadStatus(board, root.thread_id),
		reply_count: replyCount,
		results: [
			{
				...metadata(target),
				text: slice.text,
				offset_chars: charOffset,
				n_chars: chars.length,
				...(stillMoreInPost ? { truncated: true } : {}),
			},
		],
		...(olderReplies > 0 ? { remaining_replies: olderReplies } : {}),
		...(nextCursor
			? { has_more: true, next_cursor: encodeCursor(nextCursor) }
			: {}),
	};
}

function queryRead(
	store: BoardStore,
	board: string,
	params: BoardParams,
): Record<string, unknown> {
	const cursorObj = decodeCursor(params.cursor);
	const root = store.resolveRootWithSeq(
		board,
		required(params.thread, "thread"),
	);
	const replyCount =
		store.one<{ n: number }>(
			"SELECT COUNT(*) AS n FROM posts WHERE board_id=? AND root=? AND id<>root",
			board,
			root.thread_id,
		)?.n ?? 0;
	const status = store.publicThreadStatus(board, root.thread_id);
	const summary = params.full
		? undefined
		: store.summaries.get(board, root.thread_id);
	if (summary) {
		assertCursorKeys(cursorObj, ["offset"]);
		const offset = readCursorInt(cursorObj, "offset", 0) ?? 0;
		const {
			text,
			provider: _provider,
			model: _model,
			reasoning: _reasoning,
			has_newer_posts,
			...summaryMeta
		} = summary;
		const budgetBytes = MAX_READ_BYTES - 1500;
		const points = Array.from(text);
		if (
			offset === 0 &&
			Buffer.byteLength(JSON.stringify(text)) <= budgetBytes
		) {
			return {
				view: "summary",
				thread_id: root.thread_id,
				channel_name: root.channel_name,
				...status,
				reply_count: replyCount,
				root_post: metadata(root),
				summary: {
					...summaryMeta,
					...(has_newer_posts ? { has_newer_posts } : {}),
					text,
				},
			};
		}
		if (offset >= points.length) throw new Error("Invalid cursor");
		const slice = sliceCharsToFitBytes(points, offset, budgetBytes);
		const hasMore = slice.nextOffset < points.length;
		return {
			view: "summary",
			thread_id: root.thread_id,
			channel_name: root.channel_name,
			...status,
			reply_count: replyCount,
			root_post: metadata(root),
			summary: {
				...summaryMeta,
				...(has_newer_posts ? { has_newer_posts } : {}),
				text: slice.text,
				offset_chars: offset,
				n_chars: points.length,
				...(hasMore ? { truncated: true } : {}),
			},
			...(hasMore
				? {
						has_more: true,
						next_cursor: encodeCursor({ offset: slice.nextOffset }),
					}
				: {}),
		};
	}

	assertCursorKeys(cursorObj, ["before_seq", "post_seq", "char_offset"]);
	if (
		cursorObj !== undefined &&
		("post_seq" in cursorObj || "char_offset" in cursorObj)
	) {
		assertCursorKeys(cursorObj, ["post_seq", "char_offset"]);
		const postSeq = readCursorInt(cursorObj, "post_seq", 1);
		const charOffset = readCursorInt(cursorObj, "char_offset", 0);
		if (postSeq === undefined || charOffset === undefined)
			throw new Error("Invalid cursor");
		const target = store.one<PostWithSeq>(
			`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND root=? AND seq=?`,
			board,
			root.thread_id,
			postSeq,
		);
		if (!target) throw new Error("Post not found for cursor");
		return sliceMonsterPostPage(
			store,
			board,
			root,
			replyCount,
			target,
			charOffset,
			MAX_READ_BYTES - 1500,
		);
	}

	const beforeSeq = readCursorInt(cursorObj, "before_seq", 1);
	if (beforeSeq === undefined) {
		const rootObj = fullPost(root);
		if (Buffer.byteLength(JSON.stringify(rootObj)) > MAX_READ_BYTES - 2000) {
			const chars = Array.from(root.text);
			const slice = sliceCharsToFitBytes(chars, 0, MAX_READ_BYTES - 2000);
			return {
				view: "full",
				thread_id: root.thread_id,
				channel_name: root.channel_name,
				...status,
				reply_count: replyCount,
				root_post: {
					...metadata(root),
					text: slice.text,
					offset_chars: 0,
					n_chars: chars.length,
					truncated: true,
				},
				results: [],
				...(replyCount > 0 ? { remaining_replies: replyCount } : {}),
				has_more: true,
				next_cursor: encodeCursor({
					post_seq: root.seq,
					char_offset: slice.nextOffset,
				}),
			};
		}

		const replies = store.all<PostWithSeq>(
			`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND root=? AND id<>root ORDER BY seq DESC LIMIT 200`,
			board,
			root.thread_id,
		);
		const base = {
			view: "full",
			thread_id: root.thread_id,
			channel_name: root.channel_name,
			...status,
			reply_count: replyCount,
			root_post: rootObj,
		};
		const includedDesc: PostWithSeq[] = [];
		for (const reply of replies) {
			const candidate = {
				...base,
				results: [...includedDesc, reply]
					.reverse()
					.map((item) => fullPost(item, ["channel_name", "thread_id"])),
				remaining_replies: replyCount,
				has_more: true,
				next_cursor: encodeCursor({ before_seq: reply.seq }),
			};
			if (Buffer.byteLength(JSON.stringify(candidate)) > MAX_READ_BYTES) break;
			includedDesc.push(reply);
		}
		if (includedDesc.length === 0 && replies.length > 0) {
			const firstReply = replies[0]!;
			const emptyBytes = Buffer.byteLength(
				JSON.stringify({
					...base,
					results: [],
					remaining_replies: replyCount,
					has_more: true,
					next_cursor: encodeCursor({
						post_seq: firstReply.seq,
						char_offset: 65536,
					}),
				}),
			);
			const room = MAX_READ_BYTES - emptyBytes - 400;
			if (room >= 4000) {
				const chars = Array.from(firstReply.text);
				const slice = sliceCharsToFitBytes(chars, 0, room);
				const olderCount = replyCount - 1;
				return {
					...base,
					results: [
						{
							...metadata(firstReply),
							text: slice.text,
							offset_chars: 0,
							n_chars: chars.length,
							truncated: true,
						},
					],
					...(olderCount > 0 ? { remaining_replies: olderCount } : {}),
					has_more: true,
					next_cursor: encodeCursor({
						post_seq: firstReply.seq,
						char_offset: slice.nextOffset,
					}),
				};
			}
			return {
				...base,
				results: [],
				remaining_replies: replyCount,
				has_more: true,
				next_cursor: encodeCursor({ before_seq: firstReply.seq + 1 }),
			};
		}
		const included = includedDesc.reverse();
		const oldestSeq = included[0]?.seq;
		const olderCount =
			oldestSeq !== undefined
				? (store.one<{ n: number }>(
						"SELECT COUNT(*) AS n FROM posts WHERE board_id=? AND root=? AND id<>root AND seq<?",
						board,
						root.thread_id,
						oldestSeq,
					)?.n ?? 0)
				: 0;
		return {
			...base,
			results: included.map((item) =>
				fullPost(item, ["channel_name", "thread_id"]),
			),
			...(olderCount > 0
				? {
						remaining_replies: olderCount,
						has_more: true,
						next_cursor: encodeCursor({ before_seq: oldestSeq }),
					}
				: {}),
		};
	}

	const replies = store.all<PostWithSeq>(
		`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND root=? AND id<>root AND seq<? ORDER BY seq DESC LIMIT 200`,
		board,
		root.thread_id,
		beforeSeq,
	);
	const base = {
		view: "full",
		thread_id: root.thread_id,
		channel_name: root.channel_name,
		...status,
		reply_count: replyCount,
	};
	const includedDesc: PostWithSeq[] = [];
	for (const reply of replies) {
		const candidate = {
			...base,
			results: [...includedDesc, reply]
				.reverse()
				.map((item) => fullPost(item, ["channel_name", "thread_id"])),
			remaining_replies: replyCount,
			has_more: true,
			next_cursor: encodeCursor({ before_seq: reply.seq }),
		};
		if (Buffer.byteLength(JSON.stringify(candidate)) > MAX_READ_BYTES) break;
		includedDesc.push(reply);
	}
	if (includedDesc.length === 0 && replies.length > 0) {
		return sliceMonsterPostPage(
			store,
			board,
			root,
			replyCount,
			replies[0]!,
			0,
			MAX_READ_BYTES - 1500,
		);
	}
	const included = includedDesc.reverse();
	const oldestSeq = included[0]?.seq;
	const olderCount =
		oldestSeq !== undefined
			? (store.one<{ n: number }>(
					"SELECT COUNT(*) AS n FROM posts WHERE board_id=? AND root=? AND id<>root AND seq<?",
					board,
					root.thread_id,
					oldestSeq,
				)?.n ?? 0)
			: 0;
	return {
		...base,
		results: included.map((item) =>
			fullPost(item, ["channel_name", "thread_id"]),
		),
		...(olderCount > 0
			? {
					remaining_replies: olderCount,
					has_more: true,
					next_cursor: encodeCursor({ before_seq: oldestSeq }),
				}
			: {}),
	};
}

export function queryBoard(
	store: BoardStore,
	ownBoard: string | undefined,
	params: BoardParams,
): Record<string, unknown> {
	if (params.action === "list") return queryList(store, ownBoard, params);
	const board = required(params.board ?? ownBoard, "board");
	if (params.action === "read") return queryRead(store, board, params);
	if (params.action === "search") return searchBoard(store, board, params);
	throw new Error(`Unsupported board read: ${params.action}`);
}
