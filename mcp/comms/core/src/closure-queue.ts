import type { DatabaseSync } from "node:sqlite";
import type { ThreadQueueStatus } from "./archive-contract.ts";
import type { SummaryModelSelection } from "./summary-model.ts";
import type { ClosureInput } from "./store.ts";

// Longer than the Pi request deadline, with renewal while a worker owns the claim.
export const QUEUE_HEARTBEAT_MS = 5_000;
const QUEUE_LEASE_MS = 330_000;

export interface ClosureVersion {
	statusMessageId: string | null;
	latestMessageId: string;
}

export interface QueueClaim {
	seq: number;
	token: string;
	version: ClosureVersion;
}

export interface QueueJob extends ClosureInput {
	seq: number;
	author: string;
	provider: string;
	model: string;
	reasoning: NonNullable<SummaryModelSelection["reasoning"]> | null;
	status_message_id: string | null;
	latest_message_id: string;
}

const JOB_COLUMNS =
	"seq,thread_id,status,comment,author,provider,model,reasoning,status_message_id,latest_message_id";
const SCHEMA = `CREATE TABLE IF NOT EXISTS board_closure_queue (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	board_id TEXT NOT NULL, thread_id TEXT NOT NULL, author TEXT NOT NULL,
	status TEXT NOT NULL CHECK(status IN ('completed','abandoned')), comment TEXT NOT NULL,
	provider TEXT NOT NULL, model TEXT NOT NULL, reasoning TEXT,
	status_message_id TEXT, latest_message_id TEXT NOT NULL,
	state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','failed')),
	lease_token TEXT, lease_until INTEGER, error TEXT,
	CHECK((state='running' AND lease_token IS NOT NULL AND lease_until IS NOT NULL)
		OR (state<>'running' AND lease_token IS NULL AND lease_until IS NULL)),
	CHECK((state='failed') = (error IS NOT NULL)),
	UNIQUE(board_id,thread_id)
); CREATE INDEX IF NOT EXISTS board_closure_queue_order ON board_closure_queue(board_id,seq);`;
const RECEIPT_SCHEMA = `CREATE TABLE IF NOT EXISTS board_closure_receipts (
	board_id TEXT NOT NULL, request_id TEXT NOT NULL,
	thread_id TEXT NOT NULL, request_hash TEXT NOT NULL,
	PRIMARY KEY(board_id,request_id)
);`;

/** Operations are synchronous; owners supply the transaction for multi-step changes. */
export class ClosureQueue {
	private readonly db: DatabaseSync;
	constructor(db: DatabaseSync) {
		this.db = db;
	}

	private hasQueue() {
		return Boolean(
			this.db
				.prepare(
					"SELECT 1 FROM sqlite_master WHERE type='table' AND name='board_closure_queue'",
				)
				.get(),
		);
	}

	receipt(board: string, key: string) {
		if (
			!this.db
				.prepare(
					"SELECT 1 FROM sqlite_master WHERE type='table' AND name='board_closure_receipts'",
				)
				.get()
		)
			return undefined;
		return this.db
			.prepare(
				"SELECT thread_id,request_hash FROM board_closure_receipts WHERE board_id=? AND request_id=?",
			)
			.get(board, key) as
			| { thread_id: string; request_hash: string }
			| undefined;
	}

	// Enqueue and cancellation receipts must outlive the job.
	recordReceipt(
		board: string,
		key: string,
		thread: string,
		requestHash: string,
	) {
		this.db.exec(RECEIPT_SCHEMA);
		this.db
			.prepare("INSERT INTO board_closure_receipts VALUES(?,?,?,?)")
			.run(board, key, thread, requestHash);
	}

	status(board: string, thread: string) {
		if (!this.hasQueue()) return null;
		const status = this.db
			.prepare(
				"SELECT state,status,error FROM board_closure_queue WHERE board_id=? AND thread_id=?",
			)
			.get(board, thread) as ThreadQueueStatus | undefined;
		return status ? { ...status } : null;
	}

	list(board: string, limit: number, offset: number) {
		if (!this.hasQueue()) return [];
		return this.db
			.prepare(
				`SELECT thread_id,status,substr(comment,1,500) AS comment,length(comment)>500 AS comment_truncated,provider,model,reasoning,state,error
			FROM board_closure_queue WHERE board_id=? ORDER BY seq LIMIT ? OFFSET ?`,
			)
			.all(board, limit, offset)
			.map((row) => ({
				...row,
				comment_truncated: row["comment_truncated"] === 1,
			}));
	}

	enqueue(
		board: string,
		closure: ClosureInput,
		author: string,
		model: SummaryModelSelection,
		version: ClosureVersion,
	) {
		this.db.exec(SCHEMA);
		const result = this.db
			.prepare(
				`INSERT INTO board_closure_queue
			(board_id,thread_id,author,status,comment,provider,model,reasoning,status_message_id,latest_message_id)
			VALUES (?,?,?,?,?,?,?,?,?,?)
			ON CONFLICT(board_id,thread_id) DO NOTHING`,
			)
			.run(
				board,
				closure.thread_id,
				author,
				closure.status,
				closure.comment,
				model.provider,
				model.model,
				model.reasoning ?? null,
				version.statusMessageId,
				version.latestMessageId,
			);
		if (result.changes !== 1)
			throw new Error(
				"Thread already has a queued closure. Cancel it before marking it again.",
			);
		return { thread_id: closure.thread_id, state: "queued" };
	}

	retry(board: string, thread: string, version: ClosureVersion) {
		const job = this.hasQueue()
			? (this.db
					.prepare(
						`SELECT ${JOB_COLUMNS} FROM board_closure_queue WHERE board_id=? AND thread_id=? AND state='failed'`,
					)
					.get(board, thread) as QueueJob | undefined)
			: undefined;
		if (!job) throw new Error("Thread has no failed queued closure");
		this.remove(board, thread);
		return this.enqueue(
			board,
			job,
			job.author,
			{
				provider: job.provider,
				model: job.model,
				...(job.reasoning === null ? {} : { reasoning: job.reasoning }),
			},
			version,
		);
	}

	remove(board: string, thread: string) {
		return (
			this.hasQueue() &&
			this.db
				.prepare(
					"DELETE FROM board_closure_queue WHERE board_id=? AND thread_id=?",
				)
				.run(board, thread).changes === 1
		);
	}

	startupCutoff(board: string) {
		if (!this.hasQueue()) return 0;
		const row = this.db
			.prepare(
				"SELECT MAX(seq) AS cutoff FROM board_closure_queue WHERE board_id=? AND state<>'failed'",
			)
			.get(board);
		return Number(row?.["cutoff"] ?? 0);
	}

	claimNext(board: string, cutoff: number, token: string, now: number) {
		if (!this.hasQueue()) return {};
		const job = this.db
			.prepare(
				`UPDATE board_closure_queue SET state='running', lease_token=?, lease_until=?
			WHERE seq=(SELECT seq FROM board_closure_queue WHERE board_id=? AND seq<=?
				AND (state='queued' OR (state='running' AND lease_until<=?)) ORDER BY seq LIMIT 1)
			RETURNING ${JOB_COLUMNS}`,
			)
			.get(token, now + QUEUE_LEASE_MS, board, cutoff, now) as
			| QueueJob
			| undefined;
		if (job) return { job };
		const row = this.db
			.prepare(
				"SELECT MIN(lease_until) AS expiry FROM board_closure_queue WHERE board_id=? AND seq<=? AND state='running'",
			)
			.get(board, cutoff);
		const expiry = row?.["expiry"];
		return typeof expiry === "number" ? { expiry } : {};
	}

	assertClaim(board: string, thread: string, claim: QueueClaim) {
		if (
			!this.db
				.prepare(
					`SELECT 1 FROM board_closure_queue WHERE board_id=? AND thread_id=? AND seq=?
			AND state='running' AND lease_token=? AND lease_until>?`,
				)
				.get(board, thread, claim.seq, claim.token, Date.now())
		)
			throw new Error("Queued closure was cancelled or its claim expired");
	}

	renew(claim: QueueClaim, now: number) {
		return (
			this.db
				.prepare(
					"UPDATE board_closure_queue SET lease_until=? WHERE seq=? AND state='running' AND lease_token=? AND lease_until>?",
				)
				.run(now + QUEUE_LEASE_MS, claim.seq, claim.token, now).changes === 1
		);
	}

	release(claim: QueueClaim, error: string | null) {
		this.db
			.prepare(
				`UPDATE board_closure_queue SET state=?, lease_token=NULL, lease_until=NULL, error=?
			WHERE seq=? AND state='running' AND lease_token=?`,
			)
			.run(error === null ? "queued" : "failed", error, claim.seq, claim.token);
	}
}
