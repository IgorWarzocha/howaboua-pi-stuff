import type { BoardStore } from "./store.ts";

const RECEIPT_SCHEMA = `CREATE TABLE IF NOT EXISTS thread_deletion_receipts (
	board_id TEXT NOT NULL, request_id TEXT NOT NULL, thread_id TEXT NOT NULL,
	is_delete INTEGER NOT NULL CHECK(is_delete IN (0,1)), PRIMARY KEY(board_id,request_id));`;

export function deletionReceipt(store: BoardStore, board: string, key: string) {
	if (
		!store.one(
			"SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_deletion_receipts'",
		)
	)
		return undefined;
	return store.one<{ thread_id: string; is_delete: number }>(
		"SELECT thread_id,is_delete FROM thread_deletion_receipts WHERE board_id=? AND request_id=?",
		board,
		key,
	);
}

/** Runs within the archive mutation transaction. Receipts retain no post contents. */
export function deleteThread(
	store: BoardStore,
	board: string,
	thread: string,
	key: string,
) {
	const receipt = deletionReceipt(store, board, key);
	if (receipt) {
		if (!receipt.is_delete || receipt.thread_id !== thread)
			throw new Error(
				"Invocation ID already used for a different Board action",
			);
		return { thread_id: thread, deleted: true };
	}
	if (
		store.one(
			"SELECT 1 FROM posts WHERE board_id=? AND request_id=?",
			board,
			key,
		)
	)
		throw new Error("Invocation ID already used for a different Board action");
	store.root(board, thread);
	store.db.exec(RECEIPT_SCHEMA);
	store.run(
		`INSERT INTO thread_deletion_receipts(board_id,request_id,thread_id,is_delete)
		SELECT board_id,request_id,root,0 FROM posts WHERE board_id=? AND root=?
		ON CONFLICT(board_id,request_id) DO NOTHING`,
		board,
		thread,
	);
	store.run(
		"INSERT INTO thread_deletion_receipts VALUES(?,?,?,1)",
		board,
		key,
		thread,
	);
	store.summaries.discard(board, thread);
	store.queue.remove(board, thread);
	store.run(
		"DELETE FROM subscriptions WHERE board_id=? AND target=?",
		board,
		`thread:${thread}`,
	);
	store.run(
		"DELETE FROM thread_statuses WHERE board_id=? AND thread_id=?",
		board,
		thread,
	);
	store.run("DELETE FROM posts WHERE board_id=? AND root=?", board, thread);
	return { thread_id: thread, deleted: true };
}
