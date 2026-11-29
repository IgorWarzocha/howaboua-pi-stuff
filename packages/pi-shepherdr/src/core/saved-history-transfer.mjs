import { Buffer } from "node:buffer";

export const SAVED_HISTORY_LIMITS = Object.freeze({
	recordBytes: 7 * 1024 * 1024 - 1024,
	retainedBytes: 48 * 1024 * 1024,
	retainedRecords: 100_000,
});
export const SAVED_HISTORY_WIRE_BYTES = 56 * 1024 * 1024;
export const SAVED_HISTORY_TIMEOUT_MS = 180_000;
const PART_BYTES = 512 * 1024;
const MAX_TRANSFERS = 2;
const TOO_LARGE =
	"Saved history is too large to transfer; open it on its machine to read it";

/** @typedef {Awaited<ReturnType<typeof import("@howaboua/pi-agent-comms/saved-session").readSavedNotesSession>>} SavedSession */
/** @typedef {{entry: SavedSession["entries"][number], active: boolean}} SavedHistoryRecord */

/** @param {SavedSession} snapshot */
function* parts(snapshot) {
	let branch = 0;
	let part = 0;
	let totalBytes = 0;
	let bytes = 0;
	/** @type {SavedHistoryRecord[]} */
	let records = [];
	for (const entry of snapshot.entries) {
		// The history reader retains active entries by reference in both arrays.
		const active = entry === snapshot.branch[branch];
		if (active) branch++;
		const record = { entry, active };
		const size = Buffer.byteLength(JSON.stringify(record)) + 1;
		totalBytes += size;
		if (
			size > SAVED_HISTORY_LIMITS.recordBytes + 256 ||
			totalBytes > SAVED_HISTORY_WIRE_BYTES
		)
			throw new Error(TOO_LARGE);
		if (records.length && bytes + size > PART_BYTES) {
			yield {
				kind: /** @type {const} */ ("saved-history-part"),
				part: part++,
				records,
			};
			records = [];
			bytes = 0;
		}
		records.push(record);
		bytes += size;
	}
	if (branch !== snapshot.branch.length)
		throw new Error("Saved history snapshot has an invalid branch");
	if (records.length)
		yield {
			kind: /** @type {const} */ ("saved-history-part"),
			part: part++,
			records,
		};
	return {
		kind: /** @type {const} */ ("saved-history-end"),
		part,
		threadId: snapshot.threadId,
		savedAt: snapshot.savedAt,
	};
}

/** @typedef {{controller: AbortController, timer: NodeJS.Timeout} & (
 *  {phase: "reading"} |
 *  {phase: "ready", part: number, iterator: ReturnType<typeof parts>}
 * )} Transfer */

/** One immutable snapshot per request. A pull is credit for only one wire message. */
export function savedHistoryTransfers() {
	/** @type {Map<string, Transfer>} */
	const transfers = new Map();
	/** @param {string} id */
	function release(id) {
		const transfer = transfers.get(id);
		if (!transfer) return;
		clearTimeout(transfer.timer);
		transfer.controller.abort();
		// Keep the slot until an in-flight reader has closed its file.
		if (transfer.phase === "ready") transfers.delete(id);
	}
	/** @param {string} id @param {number} part */
	function next(id, part) {
		const transfer = transfers.get(id);
		if (transfer?.phase !== "ready" || transfer.part !== part)
			throw new Error(
				"Saved history transfer expired or is out of order; retry the lookup",
			);
		try {
			const result = transfer.iterator.next();
			if (result.done) release(id);
			else transfer.part++;
			return result.value;
		} catch (error) {
			release(id);
			throw error;
		}
	}
	return {
		/** @param {string} id @param {AbortSignal} signal @param {(signal: AbortSignal) => Promise<SavedSession>} read */
		async start(id, signal, read) {
			signal.throwIfAborted();
			if (transfers.has(id) || transfers.size >= MAX_TRANSFERS)
				throw new Error(
					"Too many saved history transfers on this connection; retry the lookup",
				);
			const controller = new AbortController();
			const timer = setTimeout(() => release(id), SAVED_HISTORY_TIMEOUT_MS);
			timer.unref();
			transfers.set(id, { phase: "reading", controller, timer });
			try {
				const combined = AbortSignal.any([signal, controller.signal]);
				const snapshot = await read(combined);
				combined.throwIfAborted();
				transfers.set(id, {
					phase: "ready",
					controller,
					timer,
					part: 0,
					iterator: parts(snapshot),
				});
				return next(id, 0);
			} catch (error) {
				clearTimeout(timer);
				transfers.delete(id);
				throw error;
			}
		},
		next,
		release,
		close() {
			for (const id of transfers.keys()) release(id);
		},
	};
}
