import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import {
	BoardStore,
	type ClosureQueue,
	QUEUE_HEARTBEAT_MS,
	type QueueClaim,
	type QueueJob,
} from "@howaboua/agent-comms-core";
import { closeArchiveThread } from "./archive-closure.ts";

const MAX_HEARTBEAT_FAILURES = 3;

async function processClaim(
	path: string,
	board: string,
	job: QueueJob,
	token: string,
	change: <T>(operation: (queue: ClosureQueue) => T) => T,
	shutdown?: AbortSignal,
) {
	const claim: QueueClaim = {
		seq: job.seq,
		token,
		version: {
			statusMessageId: job.status_message_id,
			latestMessageId: job.latest_message_id,
		},
	};
	const lost = new AbortController();
	const signal = shutdown
		? AbortSignal.any([shutdown, lost.signal])
		: lost.signal;
	let consecutiveFailures = 0;
	let lastRenewedAt = Date.now();
	const heartbeat = setInterval(() => {
		try {
			if (change((queue) => queue.renew(claim, Date.now()))) {
				consecutiveFailures = 0;
				lastRenewedAt = Date.now();
				return;
			}
			lost.abort(
				new Error("Queued closure was cancelled or its claim expired"),
			);
		} catch (error) {
			consecutiveFailures++;
			if (
				consecutiveFailures >= MAX_HEARTBEAT_FAILURES ||
				Date.now() - lastRenewedAt >= 300_000
			)
				lost.abort(error);
		}
	}, QUEUE_HEARTBEAT_MS);
	heartbeat.unref();
	try {
		await closeArchiveThread(
			path,
			{
				source: "archive",
				boardId: board,
				agentName: job.author,
				invocationNamespace: "/queue",
				members: [],
			},
			job,
			String(job.seq),
			{
				provider: job.provider,
				model: job.model,
				...(job.reasoning === null ? {} : { reasoning: job.reasoning }),
			},
			signal,
			claim,
		);
	} catch (error) {
		const message = Array.from(
			(error instanceof Error ? error.message : String(error)).replace(
				/\p{Cc}/gu,
				" ",
			),
		)
			.slice(0, 500)
			.join("");
		// Release back to queued on graceful shutdown or transient claim loss.
		const requeue = Boolean(shutdown?.aborted || lost.signal.aborted);
		change((queue) =>
			queue.release(
				claim,
				requeue ? null : message || "Summary generation failed",
			),
		);
	} finally {
		clearInterval(heartbeat);
	}
}

async function drainClosureQueue(
	path: string,
	board: string,
	cutoff: number,
	shutdown?: AbortSignal,
) {
	shutdown?.throwIfAborted();
	function change<T>(operation: (queue: ClosureQueue) => T) {
		const store = new BoardStore(path, true, [], board);
		try {
			return operation(store.queue);
		} finally {
			store.close();
		}
	}
	try {
		while (!shutdown?.aborted) {
			const token = randomUUID();
			const { job, expiry } = change((queue) =>
				queue.claimNext(board, cutoff, token, Date.now()),
			);
			if (job) await processClaim(path, board, job, token, change, shutdown);
			else if (expiry !== undefined) {
				const ms = Math.max(
					1,
					Math.min(QUEUE_HEARTBEAT_MS, expiry - Date.now()),
				);
				await wait(ms, undefined, shutdown ? { signal: shutdown } : {});
			} else return;
		}
	} catch (error) {
		if (!shutdown?.aborted) throw error;
	}
}

/** Drains the local server's Board queues without polling for new jobs. */
export class ServerClosureRunner {
	private readonly archivePath: string;
	private readonly shutdown = new AbortController();
	private readonly active = new Map<string, Promise<void>>();
	private readonly rerun = new Set<string>();
	constructor(archivePath: string) {
		this.archivePath = archivePath;
	}

	kickAll(): void {
		if (this.shutdown.signal.aborted) return;
		let boards: string[];
		try {
			const store = new BoardStore(this.archivePath, false);
			try {
				boards = store
					.all<{ board_id: string }>("SELECT board_id FROM boards")
					.map((row) => row.board_id);
			} finally {
				store.close();
			}
		} catch {
			return;
		}
		for (const board of boards) this.kick(board);
	}

	kick(board: string): void {
		if (this.shutdown.signal.aborted) return;
		if (this.active.has(board)) {
			this.rerun.add(board);
			return;
		}
		const run = Promise.resolve()
			.then(() => this.drain(board))
			.catch((error: unknown) => {
				if (!this.shutdown.signal.aborted)
					console.error(
						`Board queue (${board}): ${error instanceof Error ? error.message : String(error)}`,
					);
			})
			.finally(() => {
				this.active.delete(board);
				if (this.rerun.delete(board) && !this.shutdown.signal.aborted)
					this.kick(board);
			});
		this.active.set(board, run);
	}

	private async drain(board: string): Promise<void> {
		if (this.shutdown.signal.aborted) return;
		let cutoff: number;
		const reader = new BoardStore(this.archivePath, false);
		try {
			cutoff = reader.queue.startupCutoff(board);
		} finally {
			reader.close();
		}
		if (!cutoff) return;
		await drainClosureQueue(
			this.archivePath,
			board,
			cutoff,
			this.shutdown.signal,
		);
	}

	async stop(): Promise<void> {
		this.shutdown.abort();
		await Promise.allSettled(this.active.values());
	}
}
