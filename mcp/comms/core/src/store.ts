import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { caseFold } from "unicode-case-folding";
import { BOARD_ID_PATTERN } from "./client-config.ts";
import {
	ClosureQueue,
	type ClosureVersion,
	type QueueClaim,
} from "./closure-queue.ts";
import {
	agentPath,
	type BoardParams,
	MUTATIONS,
	required,
	type ThreadStatus,
} from "./contract.ts";
import { metadata, POST_COLUMNS, type PostRecord, preview } from "./paging.ts";
import { PiBoardDelivery, type PiTarget } from "./pi-delivery.ts";
import { queryBoard } from "./queries.ts";
import { serializeBoardResult } from "./response.ts";
import { BoardSessionInbox, SESSION_REF } from "./session-inbox.ts";
import { type GeneratedThreadSummary, ThreadSummaries } from "./summaries.ts";
import type { SummaryModelSelection } from "./summary-model.ts";
import { deleteThread, deletionReceipt } from "./thread-deletion.ts";
import { minuteTimestamp } from "./timestamps.ts";

export type PostWithSeq = PostRecord & { seq: number };

export type BoardScope = {
	boardId: string;
	agentName: string;
	legacyAgentName?: string;
	invocationNamespace: string;
	members: readonly string[];
} & (
	| { source: "pi"; rootSessionId: string; ownerFolder: string }
	| { source: "archive" }
);
export type ArchiveScope = Extract<BoardScope, { source: "archive" }>;
export interface ClosureInput {
	thread_id: string;
	status: Exclude<ThreadStatus, "open">;
	comment: string;
}
interface ClosureSnapshot extends ClosureVersion {
	commentTimestamp: string;
	content: string;
}
const SCHEMA = `
CREATE TABLE boards (board_id TEXT PRIMARY KEY, root_session_id TEXT NOT NULL, owner_folder TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE channels (board_id TEXT NOT NULL, name TEXT NOT NULL, name_search TEXT NOT NULL, created_at TEXT NOT NULL, author TEXT NOT NULL, PRIMARY KEY(board_id,name));
CREATE TABLE posts (seq INTEGER PRIMARY KEY AUTOINCREMENT,board_id TEXT NOT NULL,id TEXT NOT NULL,channel TEXT NOT NULL,root TEXT NOT NULL,author TEXT NOT NULL,created_at TEXT NOT NULL,text TEXT NOT NULL,body_search TEXT NOT NULL,request_id TEXT NOT NULL,request TEXT NOT NULL,UNIQUE(board_id,id),UNIQUE(board_id,request_id));
CREATE INDEX posts_channel ON posts(board_id,channel,created_at,seq);
CREATE INDEX posts_root ON posts(board_id,root,created_at,seq);
CREATE INDEX posts_order ON posts(board_id,created_at,seq);
CREATE TABLE subscriptions (board_id TEXT NOT NULL,target TEXT NOT NULL,agent TEXT NOT NULL,enabled INTEGER NOT NULL,PRIMARY KEY(board_id,target,agent));
PRAGMA user_version=1;`;
const THREAD_STATUS_SCHEMA = `CREATE TABLE IF NOT EXISTS thread_statuses (
board_id TEXT NOT NULL, thread_id TEXT NOT NULL,
status TEXT NOT NULL CHECK(status IN ('open','completed','abandoned')),
message_id TEXT NOT NULL, PRIMARY KEY(board_id,thread_id));`;

/** One transaction/connection per call. Reads never create a file, schema or board. */
export class BoardStore {
	readonly db: DatabaseSync;
	readonly summaries: ThreadSummaries;
	readonly queue: ClosureQueue;
	readonly sessions: BoardSessionInbox;
	readonly piDelivery: PiBoardDelivery;
	private readonly hasThreadStatuses: boolean;
	private readonly aliases: Map<string, string>;
	constructor(
		path: string,
		write: boolean,
		aliases: [string, string][] = [],
		archivedBoard?: string,
	) {
		this.aliases = new Map(aliases);
		const fresh = archivedBoard === undefined && !existsSync(path);
		if (write && fresh)
			mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		const file =
			write && archivedBoard !== undefined ? pathToFileURL(path) : path;
		if (file instanceof URL) file.searchParams.set("mode", "rw");
		this.db = new DatabaseSync(file instanceof URL ? file.href : file, {
			readOnly: !write,
		});
		try {
			this.db.exec("PRAGMA busy_timeout=5000");
			if (write && archivedBoard !== undefined) {
				// Reject unrelated databases before changing their journal mode.
				if (
					this.one<{ user_version: number }>("PRAGMA user_version")
						?.user_version !== 1 ||
					this.all(
						"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('boards','channels','posts','subscriptions')",
					).length !== 4
				)
					throw new Error("Unsupported board archive schema");
				this.requireBoard(archivedBoard);
			}
			if (write) {
				if (fresh) chmodSync(path, 0o600);
				this.db.exec("PRAGMA journal_mode=WAL; BEGIN IMMEDIATE");
			}
			const version = this.one<{ user_version: number }>(
				"PRAGMA user_version",
			)?.user_version;
			if (
				version === 0 &&
				write &&
				archivedBoard === undefined &&
				this.all("SELECT name FROM sqlite_master WHERE type='table'").length ===
					0
			)
				this.db.exec(SCHEMA);
			else if (version !== 1)
				throw new Error("Unsupported board archive schema");
			if (write) this.db.exec(THREAD_STATUS_SCHEMA);
			this.hasThreadStatuses = !!this.one(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_statuses'",
			);
			this.summaries = new ThreadSummaries(this.db, write);
			this.queue = new ClosureQueue(this.db);
			this.sessions = new BoardSessionInbox(this.db);
			this.piDelivery = new PiBoardDelivery(this.db);
			if (write) this.db.exec("COMMIT");
		} catch (error) {
			this.db.close();
			throw error;
		}
	}
	canonicalAgent(value: string) {
		return this.aliases.get(value) ?? value;
	}
	agentIdentities(value: string) {
		const canonical = this.canonicalAgent(value);
		return [
			canonical,
			...[...this.aliases]
				.filter(([, native]) => native === canonical)
				.map(([legacy]) => legacy),
		];
	}
	one<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
		return this.db.prepare(sql).get(...args) as T | undefined;
	}
	all<T>(sql: string, ...args: SQLInputValue[]): T[] {
		return this.db.prepare(sql).all(...args) as T[];
	}
	run(sql: string, ...args: SQLInputValue[]) {
		return this.db.prepare(sql).run(...args);
	}
	post(board: string, id: string): PostRecord {
		const post = this.one<PostRecord>(
			`SELECT ${POST_COLUMNS} FROM posts WHERE board_id=? AND id=?`,
			board,
			id,
		);
		if (!post) throw new Error("Post not found in this board");
		return post;
	}
	resolvePostWithSeq(board: string, idOrPrefix: string): PostWithSeq {
		const clean = idOrPrefix.trim().toLowerCase();
		if (clean.length === 36) {
			const exact = this.one<PostWithSeq>(
				`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND id=?`,
				board,
				clean,
			);
			if (!exact) throw new Error("Thread or post not found in this board");
			return exact;
		}
		const matches = this.all<PostWithSeq>(
			`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND id LIKE ? LIMIT 2`,
			board,
			`${clean}%`,
		);
		if (!matches.length)
			throw new Error("Thread or post not found in this board");
		if (matches.length > 1)
			throw new Error("Ambiguous ID prefix; pass more characters");
		return matches[0]!;
	}
	root(board: string, id: string): PostRecord {
		const post = this.post(board, id);
		if (post.thread_id !== id)
			throw new Error(
				`Reply ID supplied. Use root thread_id ${post.thread_id}.`,
			);
		return post;
	}
	resolveRootWithSeq(board: string, idOrPrefix: string): PostWithSeq {
		const post = this.resolvePostWithSeq(board, idOrPrefix);
		if (post.thread_id === post.message_id) return post;
		const root = this.one<PostWithSeq>(
			`SELECT seq,${POST_COLUMNS} FROM posts WHERE board_id=? AND id=?`,
			board,
			post.thread_id,
		);
		if (!root) throw new Error("Thread or post not found in this board");
		return root;
	}
	resolveRoot(board: string, idOrPrefix: string): PostRecord {
		const { seq: _seq, ...root } = this.resolveRootWithSeq(board, idOrPrefix);
		return root;
	}
	threadStatus(
		board: string,
		thread: string,
	): {
		status: ThreadStatus;
		status_message_id: string | null;
	} {
		return (
			(this.hasThreadStatuses
				? this.one<{ status: ThreadStatus; status_message_id: string }>(
						"SELECT status,message_id AS status_message_id FROM thread_statuses WHERE board_id=? AND thread_id=?",
						board,
						thread,
					)
				: undefined) ?? { status: "open", status_message_id: null }
		);
	}
	publicThreadStatus(board: string, thread: string) {
		const { status, status_message_id } = this.threadStatus(board, thread);
		return {
			status,
			...(status_message_id === null ? {} : { status_message_id }),
		};
	}
	channel(board: string, name: string) {
		const channel = this.one<{
			channel_name: string;
			created_at: string;
			created_by: string;
			message_count: number;
			last_message_id: string | null;
		}>(
			`SELECT name AS channel_name,created_at,author AS created_by,
		(SELECT COUNT(*) FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name) AS message_count,
		(SELECT id FROM posts p WHERE p.board_id=c.board_id AND p.channel=c.name ORDER BY seq DESC LIMIT 1) AS last_message_id
		FROM channels c WHERE board_id=? AND name=?`,
			board,
			name,
		);
		if (!channel) throw new Error("Channel not found in this board");
		return channel;
	}
	private requireBoard(boardId: string) {
		if (!this.one("SELECT 1 FROM boards WHERE board_id=?", boardId))
			throw new Error("Board not found in this archive");
	}
	hasPiBoard(boardId: string, rootSessionId: string) {
		const row = this.one<{ root_session_id: string }>(
			"SELECT root_session_id FROM boards WHERE board_id=?",
			boardId,
		);
		if (!row) return false;
		if (row.root_session_id !== rootSessionId)
			throw new Error("Current Pi session does not own this Board");
		return true;
	}
	readPiEnrollment(
		board: string,
		rootSessionId: string,
		targets: readonly PiTarget[],
	) {
		return this.transaction(false, () => {
			if (!this.hasPiBoard(board, rootSessionId)) return;
			return this.piDelivery.hasDirectory(board, targets)
				? this.piDelivery.latestPostSequence(board)
				: false;
		});
	}
	reconcilePiEnrollment(
		board: string,
		rootSessionId: string,
		targets: readonly PiTarget[],
	) {
		return this.transaction(true, () => {
			if (!this.hasPiBoard(board, rootSessionId)) return;
			return this.piDelivery.reconcile(board, targets);
		});
	}
	readSessionDelivery(board: string, ref: string) {
		return this.transaction(false, () => {
			this.requireBoard(board);
			return this.sessions.read(board, ref);
		});
	}
	enrollSession(board: string, ref: string, host: string) {
		return this.transaction(true, () => {
			this.requireBoard(board);
			this.sessions.enroll(board, ref, host);
			const page = this.sessions.read(board, ref);
			if (!page) throw new Error("Board session could not be registered");
			return page;
		});
	}
	claimSessionDelivery(board: string, ref: string, host: string) {
		return this.transaction(true, () => {
			this.requireBoard(board);
			return this.sessions.claim(board, ref, host);
		});
	}
	acknowledgeSession(
		board: string,
		ref: string,
		ids: readonly string[],
		announce: boolean,
	) {
		return this.transaction(true, () => {
			this.requireBoard(board);
			return this.sessions.acknowledge(board, ref, ids, announce);
		});
	}
	deregisterSession(board: string, ref: string) {
		return this.transaction(true, () => {
			this.requireBoard(board);
			return this.sessions.deregister(board, ref);
		});
	}
	ensureBoardRow(boardId: string, ownerFolder: string) {
		return this.transaction(true, () => {
			if (this.one("SELECT 1 FROM boards WHERE board_id=?", boardId))
				return false;
			this.run(
				"INSERT INTO boards VALUES(?,?,?,?)",
				boardId,
				"standalone",
				ownerFolder,
				minuteTimestamp(),
			);
			return true;
		});
	}
	read(
		boardId: string | undefined,
		params: BoardParams,
		requireExisting = false,
	) {
		return this.transaction(false, () => {
			if (
				requireExisting &&
				boardId !== undefined &&
				!(params.action === "list" && params.of === "boards")
			)
				this.requireBoard(boardId);
			if (params.action === "list" && params.of === "agents")
				return {
					value: this.sessions.listTargets(
						required(boardId, "board"),
						params,
						this.piDelivery.available,
					),
					recipients: [],
				};
			return { value: queryBoard(this, boardId, params), recipients: [] };
		});
	}
	execute(scope: BoardScope, params: BoardParams, requestId: string) {
		if (!MUTATIONS.has(params.action)) return this.read(scope.boardId, params);
		return this.transaction(true, () => {
			if (scope.source === "archive") this.requireBoard(scope.boardId);
			const result = this.mutate(scope, params, requestId);
			serializeBoardResult(result.value, true);
			return result;
		});
	}
	executeArchiveStatus(
		scope: ArchiveScope,
		params: BoardParams,
		requestId: string,
		model: SummaryModelSelection | undefined,
	) {
		const { boardId } = scope;
		const { status } = params;
		if (params.action !== "status" || status === undefined)
			throw new Error("A thread status is required");
		const invocation = postInvocation(scope, params, requestId);
		return this.transaction(true, () => {
			this.requireBoard(boardId);
			const accepted = this.queue.receipt(boardId, invocation.key);
			if (accepted) {
				if (accepted.request_hash !== closureRequestHash(invocation.request))
					throw new Error(
						"Invocation ID already used for a different Board action",
					);
				this.root(boardId, accepted.thread_id);
				return closureReceiptResult(accepted.thread_id, status);
			}
			const posted = this.replayedPost(boardId, params, invocation);
			if (posted) return posted.value;
			const { thread_id } = this.resolveRoot(
				boardId,
				required(params.thread, "thread"),
			);
			const recordReceipt = () => {
				this.queue.recordReceipt(
					boardId,
					invocation.key,
					thread_id,
					closureRequestHash(invocation.request),
				);
				return closureReceiptResult(thread_id, status);
			};
			if (status !== "open" && model) {
				const closure = {
					thread_id,
					status,
					comment: required(params.text, "text"),
				};
				this.enqueueClosure(scope, closure, model);
				return recordReceipt();
			}
			if (
				status === "open" &&
				this.threadStatus(boardId, thread_id).status === "open" &&
				this.queue.remove(boardId, thread_id)
			)
				return recordReceipt();
			const { value } = this.publish(scope, params, requestId);
			serializeBoardResult(value, true);
			return value;
		});
	}
	adminDeleteThread(scope: ArchiveScope, threadId: string, requestId: string) {
		return this.transaction(true, () => {
			this.requireBoard(scope.boardId);
			const key = invocationKey(scope, requestId);
			if (this.queue.receipt(scope.boardId, key))
				throw new Error(
					"Invocation ID already used for a different Board action",
				);
			return deleteThread(this, scope.boardId, threadId, key);
		});
	}
	adminCancelQueue(boardId: string, threadId: string) {
		return this.transaction(true, () => {
			this.requireBoard(boardId);
			if (!this.queue.remove(boardId, threadId))
				throw new Error("Thread has no queued closure");
			return { thread_id: threadId, cancelled: true };
		});
	}
	adminRetryQueue(boardId: string, threadId: string) {
		return this.transaction(true, () => {
			this.requireBoard(boardId);
			return this.queue.retry(
				boardId,
				threadId,
				this.openClosureVersion(boardId, threadId),
			);
		});
	}
	enqueueArchiveClosure(
		scope: ArchiveScope,
		closure: ClosureInput,
		model: SummaryModelSelection,
		requestId?: string,
	) {
		const params = archiveClosureParams(closure);
		const invocation = requestId
			? postInvocation(scope, params, requestId)
			: undefined;
		return this.transaction(true, () => {
			this.requireBoard(scope.boardId);
			if (invocation) {
				const accepted = this.queue.receipt(scope.boardId, invocation.key);
				if (accepted) {
					if (accepted.request_hash !== closureRequestHash(invocation.request))
						throw new Error(
							"Invocation ID already used for a different Board action",
						);
					this.root(scope.boardId, accepted.thread_id);
					return { thread_id: accepted.thread_id, state: "queued" };
				}
				if (this.replayedPost(scope.boardId, params, invocation))
					throw new Error(
						"Invocation ID already used for a different Board action",
					);
			}
			const queued = this.enqueueClosure(scope, closure, model);
			if (invocation) {
				this.queue.recordReceipt(
					scope.boardId,
					invocation.key,
					closure.thread_id,
					closureRequestHash(invocation.request),
				);
			}
			return queued;
		});
	}
	private enqueueClosure(
		scope: ArchiveScope,
		closure: ClosureInput,
		model: SummaryModelSelection,
	) {
		archiveClosureParams(closure);
		return this.queue.enqueue(
			scope.boardId,
			closure,
			scope.agentName,
			model,
			this.openClosureVersion(scope.boardId, closure.thread_id),
		);
	}
	prepareArchiveClosure(
		scope: ArchiveScope,
		closure: ClosureInput,
		requestId: string,
		claim?: QueueClaim,
	) {
		const params = archiveClosureParams(closure);
		return this.transaction(false, () => {
			this.requireBoard(scope.boardId);
			if (claim)
				this.queue.assertClaim(scope.boardId, closure.thread_id, claim);
			const receipt = postInvocation(scope, params, requestId);
			const replay = this.replayedPost(scope.boardId, params, receipt);
			if (replay) return { replay: replay.value } as const;
			if (!claim && this.queue.status(scope.boardId, closure.thread_id))
				throw new Error(
					"Thread has a queued closure. Cancel it before closing immediately.",
				);
			const version = this.openClosureVersion(scope.boardId, closure.thread_id);
			if (
				claim &&
				(version.statusMessageId !== claim.version.statusMessageId ||
					version.latestMessageId !== claim.version.latestMessageId)
			)
				throw new Error(
					"Thread changed since it was queued. Review it before retrying.",
				);
			const { channel_name } = this.root(scope.boardId, closure.thread_id);
			const posts = this.all<{
				author: string;
				created_at: string;
				text: string;
			}>(
				"SELECT author,created_at,text FROM posts WHERE board_id=? AND root=? ORDER BY seq",
				scope.boardId,
				closure.thread_id,
			);
			const commentTimestamp = minuteTimestamp();
			return {
				snapshot: {
					...version,
					commentTimestamp,
					content: JSON.stringify({
						channel: channel_name,
						status: closure.status,
						posts: [
							...posts.map((post) => ({
								author: post.author,
								timestamp: minuteTimestamp(post.created_at),
								text: post.text,
							})),
							{
								author: scope.agentName,
								timestamp: commentTimestamp,
								text: closure.comment,
								closing_comment: true,
							},
						],
					}),
				} satisfies ClosureSnapshot,
			} as const;
		});
	}
	commitArchiveClosureWithoutSummary(
		scope: ArchiveScope,
		closure: ClosureInput,
		requestId: string,
	) {
		const params = archiveClosureParams(closure);
		return this.transaction(true, () => {
			this.requireBoard(scope.boardId);
			const receipt = postInvocation(scope, params, requestId);
			const replay = this.replayedPost(scope.boardId, params, receipt);
			if (replay) return replay.value;
			if (this.queue.status(scope.boardId, closure.thread_id))
				throw new Error(
					"Thread has a queued closure. Cancel it before closing immediately.",
				);
			this.openClosureVersion(scope.boardId, closure.thread_id);
			const { value } = this.publish(scope, params, requestId);
			serializeBoardResult(value, true);
			return value;
		});
	}
	commitArchiveClosure(
		scope: ArchiveScope,
		closure: ClosureInput,
		requestId: string,
		snapshot: ClosureSnapshot,
		summary: GeneratedThreadSummary,
		claim?: QueueClaim,
	) {
		const params = archiveClosureParams(closure);
		return this.transaction(true, () => {
			this.requireBoard(scope.boardId);
			if (claim)
				this.queue.assertClaim(scope.boardId, closure.thread_id, claim);
			const receipt = postInvocation(scope, params, requestId);
			const replay = this.replayedPost(scope.boardId, params, receipt);
			if (replay) return replay.value;
			const thread = closure.thread_id;
			if (!claim && this.queue.status(scope.boardId, thread))
				throw new Error("Thread was queued while summarizing. No change made.");
			const state = this.threadStatus(scope.boardId, thread);
			const latest = this.latestMessage(scope.boardId, thread);
			if (
				state.status !== "open" ||
				state.status_message_id !== snapshot.statusMessageId ||
				latest !== snapshot.latestMessageId
			)
				throw new Error(
					"Thread changed while summarizing. No change made; refresh and try again.",
				);
			const { value } = this.publish(
				scope,
				params,
				requestId,
				snapshot.commentTimestamp,
			);
			const saved = this.summaries.save(scope.boardId, {
				...summary,
				thread_id: thread,
				status_message_id: value.message_id,
				through_message_id: value.message_id,
			});
			if (!saved)
				throw new Error("Could not save the summary. No change made.");
			serializeBoardResult(value, true);
			if (claim) this.queue.remove(scope.boardId, thread);
			return value;
		});
	}
	private latestMessage(board: string, thread: string) {
		return this.one<{ id: string }>(
			"SELECT id FROM posts WHERE board_id=? AND root=? ORDER BY seq DESC LIMIT 1",
			board,
			thread,
		)?.id;
	}
	private openClosureVersion(board: string, thread: string): ClosureVersion {
		this.root(board, thread);
		const { status, status_message_id } = this.threadStatus(board, thread);
		if (status !== "open")
			throw new Error("Thread already closed. Reopen it before closing again.");
		const latestMessageId = this.latestMessage(board, thread);
		if (!latestMessageId) throw new Error("Thread has no posts");
		return { statusMessageId: status_message_id, latestMessageId };
	}
	private transaction<T>(write: boolean, execute: () => T): T {
		this.db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
		try {
			const result = execute();
			this.db.exec("COMMIT");
			return result;
		} catch (error) {
			if (this.db.isTransaction) this.db.exec("ROLLBACK");
			throw error;
		}
	}
	close() {
		this.db.close();
	}
	private ensureBoard(scope: BoardScope, now: string) {
		if (scope.source !== "pi") return;
		this.run(
			"INSERT OR IGNORE INTO boards VALUES(?,?,?,?)",
			scope.boardId,
			scope.rootSessionId,
			scope.ownerFolder,
			now,
		);
	}
	private insertChannel(scope: BoardScope, name: string, now: string) {
		this.run(
			"INSERT INTO channels VALUES(?,?,?,?,?)",
			scope.boardId,
			name,
			caseFold(name),
			now,
			scope.agentName,
		);
	}
	private subscription(
		board: string,
		target: string,
		agent: string,
		enabled: boolean,
		implicit = false,
	) {
		if (
			implicit &&
			this.one(
				"SELECT 1 FROM subscriptions WHERE board_id=? AND target=? AND agent IN (SELECT value FROM json_each(?))",
				board,
				target,
				JSON.stringify(this.agentIdentities(agent)),
			)
		)
			return;
		this.run(
			implicit
				? "INSERT OR IGNORE INTO subscriptions VALUES(?,?,?,1)"
				: "INSERT INTO subscriptions VALUES(?,?,?,?) ON CONFLICT(board_id,target,agent) DO UPDATE SET enabled=excluded.enabled",
			...[board, target, agent, ...(implicit ? [] : [enabled ? 1 : 0])],
		);
	}
	private resolve(scope: BoardScope, value: string) {
		const path = this.canonicalAgent(
			agentPath(value, scope.legacyAgentName ?? scope.agentName),
		);
		if (!scope.members.includes(path))
			throw new Error(`Agent not bound to this tree: ${path}`);
		return path;
	}
	private mutate(scope: BoardScope, params: BoardParams, requestId: string) {
		const board = scope.boardId;
		if (
			params.action === "post" ||
			params.action === "reply" ||
			params.action === "status"
		)
			return this.publish(scope, params, requestId);

		const agent =
			params.agent === undefined
				? scope.agentName
				: this.resolve(scope, params.agent);
		const root =
			params.thread === undefined
				? undefined
				: this.resolveRoot(board, params.thread);
		const channel = this.channel(
			board,
			root?.channel_name ?? required(params.channel, "channel"),
		);
		const thread_id = root?.thread_id ?? null;
		const target = root
			? `thread:${root.thread_id}`
			: `channel:${channel.channel_name}`;
		const last = root
			? (this.one<{ id: string }>(
					"SELECT id FROM posts WHERE board_id=? AND root=? ORDER BY seq DESC LIMIT 1",
					board,
					root.thread_id,
				)?.id ?? null)
			: channel.last_message_id;
		const enabled = params.action === "subscribe";
		this.subscription(board, target, agent, enabled);
		return {
			value: {
				channel_name: channel.channel_name,
				thread_id,
				agent,
				enabled,
				last_message_id: last,
			},
			recipients: [],
		};
	}
	private replayedPost(
		board: string,
		params: BoardParams,
		{ key, request }: ReturnType<typeof postInvocation>,
	) {
		if (this.queue.receipt(board, key))
			throw new Error(
				"Invocation ID already used for a different Board action",
			);
		if (deletionReceipt(this, board, key))
			throw new Error(
				"Invocation ID belongs to a deleted post or thread deletion",
			);
		const previous = this.one<{ id: string; request: string }>(
			"SELECT id,request FROM posts WHERE board_id=? AND request_id=?",
			board,
			key,
		);
		if (previous) {
			if (previous.request !== request)
				throw new Error("Invocation ID already used for a different post");
			return {
				value: {
					...metadata(this.post(board, previous.id)),
					...(params.action === "status" ? { status: params.status } : {}),
				},
				recipients: [],
			};
		}
	}
	private publish(
		scope: BoardScope,
		params: BoardParams,
		requestId: string,
		now = minuteTimestamp(),
	) {
		const board = scope.boardId;
		const receipt = postInvocation(scope, params, requestId);
		const replay = this.replayedPost(board, params, receipt);
		if (replay) return replay;
		const recipients = new Set<string>();
		const standaloneRecipients = new Set<string>();
		const piTargets = new Set<string>();
		for (const ref of params.notify ?? []) {
			if (SESSION_REF.test(ref)) {
				if (!this.sessions.hasSession(board, ref))
					throw new Error('Use a registered agent ref from list(of="agents")');
				if (ref !== scope.agentName) standaloneRecipients.add(ref);
			} else if (scope.source === "pi")
				recipients.add(this.resolve(scope, ref));
			else if (this.piDelivery.hasTarget(board, ref)) piTargets.add(ref);
			else throw new Error('Use a registered agent ref from list(of="agents")');
		}
		const id = randomUUID();
		let channel: string;
		let root: string = id;
		let channelCreated = false;
		if (params.action === "reply") {
			const post = this.resolveRoot(board, required(params.thread, "thread"));
			if (params.channel !== undefined && params.channel !== post.channel_name)
				throw new Error(
					`Thread belongs to channel ${JSON.stringify(post.channel_name)}, not ${JSON.stringify(params.channel)}`,
				);
			channel = post.channel_name;
			root = post.thread_id;
			if (this.threadStatus(board, root).status !== "open")
				throw new Error(
					scope.source === "pi"
						? "Thread closed. Parent must reopen it before replies."
						: "Thread closed. Reopen it before replying.",
				);
		} else if (params.action === "status") {
			const post = this.resolveRoot(board, required(params.thread, "thread"));
			channel = post.channel_name;
			root = post.thread_id;
		} else {
			channel = required(params.channel, "channel");
			this.ensureBoard(scope, now);
			if (
				!this.one(
					"SELECT 1 FROM channels WHERE board_id=? AND name=?",
					board,
					channel,
				)
			) {
				this.insertChannel(scope, channel, now);
				this.subscription(board, `channel:${channel}`, scope.agentName, true);
				channelCreated = true;
			}
		}
		const target = root === id ? `channel:${channel}` : `thread:${root}`;
		for (const { agent } of this.all<{ agent: string }>(
			`SELECT s.agent FROM subscriptions s WHERE s.board_id=? AND s.target=? AND s.enabled=1`,
			board,
			target,
		)) {
			const canonical = this.canonicalAgent(agent);
			const override = this.one<{ enabled: number }>(
				"SELECT enabled FROM subscriptions WHERE board_id=? AND target=? AND agent=?",
				board,
				target,
				canonical,
			);
			if (!override || override.enabled) recipients.add(canonical);
		}
		recipients.delete(scope.agentName);
		const text =
			params.action === "status"
				? params.text?.trim()
					? params.text
					: "Reopened."
				: required(params.text, "text");
		const post: PostRecord = {
			message_id: id,
			channel_name: channel,
			author: scope.agentName,
			thread_id: root,
			created_at: now,
			text,
		};
		this.run(
			"INSERT INTO posts(board_id,id,channel,root,author,created_at,text,body_search,request_id,request) VALUES(?,?,?,?,?,?,?,?,?,?)",
			board,
			id,
			channel,
			root,
			scope.agentName,
			now,
			post.text,
			caseFold(post.text),
			receipt.key,
			receipt.request,
		);
		this.sessions.notify(board, id, standaloneRecipients);
		if (scope.source === "archive")
			this.piDelivery.commit(board, id, target, piTargets);
		if (params.action === "status") {
			const status = required(params.status, "status");
			if (status === "open") this.queue.remove(board, root);
			this.run(
				`INSERT INTO thread_statuses(board_id,thread_id,status,message_id) VALUES(?,?,?,?)
				ON CONFLICT(board_id,thread_id) DO UPDATE SET status=excluded.status,message_id=excluded.message_id`,
				board,
				root,
				status,
				id,
			);
			this.summaries.discard(board, root);
		}
		this.subscription(board, `thread:${root}`, scope.agentName, true, true);
		return {
			value: {
				...metadata(post),
				...(params.action === "status" ? { status: params.status } : {}),
				...(channelCreated ? { channel_created: true } : {}),
			},
			notice: preview(post, 150),
			recipients: [...recipients],
		};
	}
}

function invocationKey(scope: BoardScope, requestId: string) {
	const key = `${scope.invocationNamespace}:${requestId}`;
	if (!requestId || Buffer.byteLength(key) > 1024)
		throw new Error("Invalid Board invocation ID");
	return key;
}

function postInvocation(
	scope: BoardScope,
	params: BoardParams,
	requestId: string,
) {
	const key = invocationKey(scope, requestId);
	const request = JSON.stringify(
		Object.fromEntries(
			Object.entries({
				...params,
				notify: params.notify ?? [],
			}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
		),
	);
	return { key, request };
}

function closureRequestHash(request: string) {
	return createHash("sha256").update(request).digest("hex");
}

function closureReceiptResult(thread_id: string, status: ThreadStatus) {
	return status === "open"
		? { thread_id, status, queue_cancelled: true }
		: { thread_id, status, queued: true };
}

/** Create or open a Board archive and ensure the named (or generated) board exists. */
export function ensureArchiveBoard(
	archivePath: string,
	boardId?: string,
	ownerFolder?: string,
): { board_id: string; created: boolean } {
	if (!archivePath)
		throw new Error("An explicit Board archive path is required");
	if (boardId !== undefined && !BOARD_ID_PATTERN.test(boardId))
		throw new Error("Invalid Board ID");
	const resolved = resolve(archivePath);
	const id = boardId ?? randomUUID();
	const store = new BoardStore(resolved, true);
	try {
		const created = store.ensureBoardRow(id, ownerFolder ?? dirname(resolved));
		return { board_id: id, created };
	} finally {
		store.close();
	}
}

function archiveClosureParams(closure: ClosureInput): BoardParams {
	const params: BoardParams = {
		action: "status",
		thread: closure.thread_id,
		status: closure.status,
		text: closure.comment,
	};
	validateMutation(params);
	if (!closure.comment.trim())
		throw new Error("Closing a thread requires nonblank text");
	return params;
}

export function validateMutation(params: BoardParams) {
	if (params.action === "post") {
		const name = required(params.channel, "channel");
		if (
			!name ||
			!name.isWellFormed() ||
			Buffer.byteLength(name) > 128 ||
			name.trim() !== name ||
			/\p{Cc}/u.test(name)
		)
			throw new Error(
				"Channel must be 1-128 UTF-8 bytes without edge whitespace/control characters",
			);
	}
	if (params.action === "post" || params.action === "reply") {
		const text = required(params.text, "text");
		if (!text || !text.isWellFormed() || Buffer.byteLength(text) > 65536)
			throw new Error("Text must be 1-65536 UTF-8 bytes");
	}
	if (params.action === "status") {
		if (params.status !== "open" && !params.text?.trim())
			throw new Error("Closing a thread requires nonblank text");
		if (
			params.text !== undefined &&
			(!params.text.isWellFormed() || Buffer.byteLength(params.text) > 65536)
		)
			throw new Error("Text must be 1-65536 UTF-8 bytes");
	}
}
