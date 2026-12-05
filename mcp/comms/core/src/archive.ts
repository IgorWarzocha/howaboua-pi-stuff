import { statSync } from "node:fs";
import { resolve } from "node:path";
import {
	DatabaseSync,
	type SQLInputValue,
	type SQLOutputValue,
} from "node:sqlite";
import { caseFold } from "unicode-case-folding";
import type {
	BoardDetail,
	BoardSummary,
	DiscussionSummary,
	Post,
	ThreadDetail,
	ThreadPage,
	ThreadStatus,
} from "./archive-contract.ts";
import { ClosureQueue } from "./closure-queue.ts";
import { minuteTimestamp } from "./timestamps.ts";

export type {
	BoardDetail,
	BoardSummary,
	ThreadDetail,
	ThreadPage,
	ThreadQueueStatus,
} from "./archive-contract.ts";
type Row = Record<string, SQLOutputValue>;
function text(row: Row, key: string): string {
	const value = row[key];
	if (typeof value !== "string")
		throw new Error(`Invalid board archive field: ${key}`);
	return value;
}
function count(row: Row, key: string): number {
	const value = row[key];
	if (typeof value !== "number" || !Number.isSafeInteger(value))
		throw new Error(`Invalid board archive count: ${key}`);
	return value;
}
function timestamp(row: Row, key: string): string {
	return minuteTimestamp(text(row, key));
}
function nullableTimestamp(row: Row, key: string): string | null {
	return row[key] === null ? null : timestamp(row, key);
}
function post(row: Row): Post {
	return {
		id: text(row, "id"),
		channel: text(row, "channel"),
		author: text(row, "author"),
		createdAt: timestamp(row, "created_at"),
		text: text(row, "text"),
	};
}

function pageCursor(params: URLSearchParams): number | undefined {
	const value = params.get("cursor");
	if (value === null) return undefined;
	if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(Number(value)))
		throw new Error("Invalid page cursor");
	return Number(value);
}

function readArchiveThreadFilters(params: URLSearchParams) {
	const query = params.get("q");
	if (query && query.length > 1000) throw new Error("Search is too long");
	return {
		query,
		channel: params.get("channel"),
		author: params.get("author"),
		full: params.get("full") === "true",
		cursor: pageCursor(params),
	};
}

/** The archive is opened read-only; no migrations, board creation or subscriptions. */
class BoardArchiveReader {
	private readonly db: DatabaseSync;
	private readonly queue: ClosureQueue;
	private readonly ownerFolder: string | undefined;
	private readonly hasThreadStatuses: boolean;
	private readonly hasThreadSummaries: boolean;
	constructor(path: string, ownerFolder: string | undefined) {
		this.ownerFolder = ownerFolder;
		statSync(path);
		const db = new DatabaseSync(path, { readOnly: true });
		try {
			db.exec("PRAGMA busy_timeout=2000; PRAGMA query_only=ON; BEGIN");
			if (db.prepare("PRAGMA user_version").get()?.["user_version"] !== 1)
				throw new Error("Unsupported board archive version");
			this.db = db;
			this.queue = new ClosureQueue(db);
			this.hasThreadStatuses = this.hasTable("thread_statuses");
			this.hasThreadSummaries = this.hasTable("thread_summaries");
		} catch (error) {
			db.close();
			throw error;
		}
	}
	close(): void {
		this.db.close();
	}
	private all(sql: string, ...args: SQLInputValue[]): Row[] {
		return this.db.prepare(sql).all(...args);
	}
	private hasTable(name: string): boolean {
		return (
			this.all(
				"SELECT name FROM sqlite_master WHERE type='table' AND name=?",
				name,
			).length > 0
		);
	}
	private status(id: string, threadId: string): ThreadStatus {
		if (!this.hasThreadStatuses) return "open";
		const value = this.all(
			"SELECT status FROM thread_statuses WHERE board_id=? AND thread_id=?",
			id,
			threadId,
		)[0]?.["status"];
		return value === "completed" || value === "abandoned" ? value : "open";
	}
	private summary(id: string, threadId: string): DiscussionSummary | null {
		if (!this.hasThreadSummaries) return null;
		const row = this.all(
			`SELECT s.*, EXISTS(SELECT 1 FROM posts p WHERE p.board_id=s.board_id AND p.root=s.thread_id
			AND p.seq>(SELECT seq FROM posts covered WHERE covered.board_id=s.board_id AND covered.id=s.through_message_id)) AS has_newer_posts
			FROM thread_summaries s WHERE s.board_id=? AND s.thread_id=?`,
			id,
			threadId,
		)[0];
		return row
			? {
					text: text(row, "text"),
					createdAt: timestamp(row, "created_at"),
					throughMessageId: text(row, "through_message_id"),
					hasNewerPosts: count(row, "has_newer_posts") === 1,
					provider: text(row, "provider"),
					model: text(row, "model"),
					reasoning: text(row, "reasoning"),
				}
			: null;
	}

	index(): BoardSummary[] {
		return this.boards();
	}

	private boardFilter(id?: string) {
		const checks = [];
		const args = [];
		if (this.ownerFolder !== undefined) {
			checks.push("b.owner_folder=?");
			args.push(this.ownerFolder);
		}
		if (id !== undefined) {
			checks.push("b.board_id=?");
			args.push(id);
		}
		return {
			where: checks.length ? `WHERE ${checks.join(" AND ")}` : "",
			args,
		};
	}

	hasBoard(id: string): boolean {
		const { where, args } = this.boardFilter(id);
		return (
			this.db.prepare(`SELECT 1 FROM boards b ${where}`).get(...args) !==
			undefined
		);
	}

	private boards(id?: string): BoardSummary[] {
		const { where, args } = this.boardFilter(id);
		return this.all(
			`SELECT b.board_id,b.root_session_id,b.created_at,
			(SELECT created_at FROM posts WHERE board_id=b.board_id ORDER BY seq DESC LIMIT 1) AS last_activity,
			(SELECT COUNT(*) FROM channels WHERE board_id=b.board_id) AS channels,
			(SELECT COUNT(*) FROM posts WHERE board_id=b.board_id) AS posts,
			(SELECT COUNT(DISTINCT author) FROM posts WHERE board_id=b.board_id) AS agents
			FROM boards b ${where}
			ORDER BY substr(COALESCE(last_activity,b.created_at),1,16) DESC,(SELECT MAX(seq) FROM posts WHERE board_id=b.board_id) DESC,b.board_id DESC`,
			...args,
		).map((row) => ({
			id: text(row, "board_id"),
			rootSessionId: text(row, "root_session_id"),
			createdAt: timestamp(row, "created_at"),
			lastActivity: nullableTimestamp(row, "last_activity"),
			channels: count(row, "channels"),
			posts: count(row, "posts"),
			agents: count(row, "agents"),
		}));
	}

	private boardNotFound() {
		return new Error(
			this.ownerFolder === undefined
				? "Board not found in this archive"
				: "Board not found in this folder",
		);
	}

	detail(id: string): BoardDetail {
		const board = this.boards(id)[0];
		if (!board) throw this.boardNotFound();
		const channels = this.all(
			`SELECT c.name,c.author,c.created_at,COUNT(p.id) AS posts,
			COUNT(CASE WHEN p.id=p.root THEN 1 END) AS threads,
			(SELECT created_at FROM posts latest WHERE latest.board_id=c.board_id AND latest.channel=c.name ORDER BY seq DESC LIMIT 1) AS last_activity
			FROM channels c LEFT JOIN posts p ON p.board_id=c.board_id AND p.channel=c.name
			WHERE c.board_id=? GROUP BY c.name ORDER BY substr(COALESCE(last_activity,c.created_at),1,16) DESC,MAX(p.seq) DESC,c.name`,
			id,
		).map((row) => ({
			name: text(row, "name"),
			author: text(row, "author"),
			createdAt: timestamp(row, "created_at"),
			posts: count(row, "posts"),
			threads: count(row, "threads"),
			lastActivity: nullableTimestamp(row, "last_activity"),
		}));
		const agents = this.all(
			`SELECT author,COUNT(*) AS posts,
			(SELECT created_at FROM posts latest WHERE latest.board_id=p.board_id AND latest.author=p.author ORDER BY seq DESC LIMIT 1) AS last_activity
			FROM posts p WHERE board_id=? GROUP BY author ORDER BY posts DESC,author`,
			id,
		).map((row) => ({
			name: text(row, "author"),
			posts: count(row, "posts"),
			lastActivity: timestamp(row, "last_activity"),
		}));
		const subscriptions = this.all(
			"SELECT target,agent,enabled FROM subscriptions WHERE board_id=? ORDER BY target,agent",
			id,
		).map((row) => ({
			target: text(row, "target"),
			agent: text(row, "agent"),
			enabled: count(row, "enabled") === 1,
		}));
		return { board, channels, agents, subscriptions };
	}

	threads(id: string, params: URLSearchParams): ThreadPage {
		if (!this.hasBoard(id)) throw this.boardNotFound();
		const { channel, query, author, full, cursor } =
			readArchiveThreadFilters(params);
		const summaries = this.hasThreadSummaries && !full;
		const where = ["r.board_id=?", "r.id=r.root"];
		const args: SQLInputValue[] = [id];
		if (channel !== null) {
			where.push("r.channel=?");
			args.push(channel);
		}
		if (query || author) {
			const match = ["m.board_id=r.board_id", "m.root=r.id"];
			if (query) {
				match.push("instr(m.body_search,?)>0");
				args.push(caseFold(query));
			}
			if (author) {
				match.push("m.author=?");
				args.push(author);
			}
			const originals = `EXISTS(SELECT 1 FROM posts m WHERE ${match.join(" AND ")})`;
			if (summaries) {
				const summaryMatch = ["s.board_id=r.board_id", "s.thread_id=r.id"];
				if (query) {
					summaryMatch.push("instr(s.body_search,?)>0");
					args.push(caseFold(query));
				}
				if (author) {
					summaryMatch.push(
						"EXISTS(SELECT 1 FROM posts a WHERE a.board_id=r.board_id AND a.root=r.id AND a.author=?)",
					);
					args.push(author);
				}
				where.push(
					`((NOT EXISTS(SELECT 1 FROM thread_summaries s WHERE s.board_id=r.board_id AND s.thread_id=r.id) AND ${originals}) OR EXISTS(SELECT 1 FROM thread_summaries s WHERE ${summaryMatch.join(" AND ")}))`,
				);
			} else where.push(originals);
		}
		const rows = this.all(
			`SELECT r.id,r.channel,r.author,r.text,r.created_at,
			(SELECT created_at FROM posts latest WHERE latest.board_id=r.board_id AND latest.root=r.id ORDER BY seq DESC LIMIT 1) AS last_activity,
			MAX(p.seq) AS last_seq,COUNT(*)-1 AS replies
			FROM posts r JOIN posts p ON p.board_id=r.board_id AND p.root=r.id
			WHERE ${where.join(" AND ")} GROUP BY r.id HAVING MAX(p.seq)<? ORDER BY last_seq DESC LIMIT 41`,
			...args,
			cursor ?? Number.MAX_SAFE_INTEGER,
		);
		const visible = rows.slice(0, 40);
		const last = visible.at(-1);
		return {
			threads: visible.map((row) => {
				const threadId = text(row, "id");
				const summary = this.summary(id, threadId);
				return {
					status: this.status(id, threadId),
					queue: this.queue.status(id, threadId),
					summarized: summary !== null,
					id: threadId,
					channel: text(row, "channel"),
					author: text(row, "author"),
					preview: Array.from(
						full ? text(row, "text") : (summary?.text ?? text(row, "text")),
					)
						.slice(0, 600)
						.join(""),
					createdAt: timestamp(row, "created_at"),
					lastActivity: timestamp(row, "last_activity"),
					replies: count(row, "replies"),
				};
			}),
			nextCursor:
				rows.length > 40 && last ? String(count(last, "last_seq")) : null,
		};
	}

	thread(id: string, threadId: string, params: URLSearchParams): ThreadDetail {
		if (!this.hasBoard(id)) throw this.boardNotFound();
		const root = this.all(
			"SELECT id,channel,author,created_at,text FROM posts WHERE board_id=? AND id=? AND root=id",
			id,
			threadId,
		)[0];
		if (!root) throw new Error("Thread not found in this board");
		const summary = this.summary(id, threadId);
		const status = this.status(id, threadId);
		const queue = this.queue.status(id, threadId);
		if (summary && params.get("full") !== "true")
			return {
				status,
				queue,
				summary,
				root: null,
				replies: [],
				nextCursor: null,
			};
		const rows = this.all(
			"SELECT seq,id,channel,author,created_at,text FROM posts WHERE board_id=? AND root=? AND id<>root AND seq>? ORDER BY seq LIMIT 81",
			id,
			threadId,
			pageCursor(params) ?? 0,
		);
		const visible = rows.slice(0, 80);
		const last = visible.at(-1);
		return {
			status,
			queue,
			summary,
			root: post(root),
			replies: visible.map(post),
			nextCursor: rows.length > 80 && last ? String(count(last, "seq")) : null,
		};
	}
}

/** Open a read-only snapshot. Close it after each group of reads. */
export function openBoardArchive(databasePath: string, ownerFolder?: string) {
	if (!databasePath)
		throw new Error("An explicit Board archive path is required");
	return new BoardArchiveReader(resolve(databasePath), ownerFolder);
}
