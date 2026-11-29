import { randomUUID } from "node:crypto";
import type { CoreRequestOptions } from "./client.js";
import { type CoreObject, object } from "./protocol.js";
import {
	SAVED_HISTORY_LIMITS,
	SAVED_HISTORY_TIMEOUT_MS,
	SAVED_HISTORY_WIRE_BYTES,
} from "./saved-history-transfer.mjs";

type Call = (
	message: CoreObject,
	options?: CoreRequestOptions,
) => Promise<unknown>;

/** Reassemble before handing anything to Notes' saved identity and route checks. */
export async function receiveSavedSession(
	call: Call,
	path: string,
	history: boolean,
	signal?: AbortSignal,
): Promise<unknown> {
	if (!history)
		return call(
			{ op: "saved_session", path, history },
			signal ? { signal } : {},
		);
	const transfer = randomUUID();
	const deadline = AbortSignal.timeout(SAVED_HISTORY_TIMEOUT_MS);
	const reading = signal ? AbortSignal.any([signal, deadline]) : deadline;
	const entries: CoreObject[] = [];
	const branch: CoreObject[] = [];
	let bytes = 0;
	let completed = false;
	const invalid = () =>
		new Error("Invalid saved history transfer; retry the lookup");
	try {
		for (let part = 0; ; part++) {
			const request =
				part === 0
					? { op: "saved_session", id: transfer, path, history }
					: { op: "saved_history_next", transfer, part };
			const value = object(await call(request, { signal: reading }));
			reading.throwIfAborted();
			// Older optional Notes readers still return the original one-frame snapshot.
			if (part === 0 && !("kind" in value)) {
				completed = true;
				return value;
			}
			if (value["part"] !== part) throw invalid();
			if (value["kind"] === "saved-history-end") {
				completed = true;
				return {
					threadId: value["threadId"],
					savedAt: value["savedAt"],
					entries,
					branch,
				};
			}
			const records = value["records"];
			if (
				value["kind"] !== "saved-history-part" ||
				!Array.isArray(records) ||
				!records.length ||
				entries.length + records.length > SAVED_HISTORY_LIMITS.retainedRecords
			)
				throw invalid();
			for (const raw of records as unknown[]) {
				const record = object(raw);
				if (typeof record["active"] !== "boolean") throw invalid();
				bytes += Buffer.byteLength(JSON.stringify(record)) + 1;
				if (bytes > SAVED_HISTORY_WIRE_BYTES)
					throw new Error(
						"Saved history is too large to transfer; open it on its machine to read it",
					);
				const entry = object(record["entry"]);
				entries.push(entry);
				if (record["active"]) branch.push(entry);
			}
		}
	} finally {
		if (!completed)
			void call(
				{ op: "saved_history_release", transfer },
				{ timeoutMs: 5000 },
			).catch(() => {});
	}
}
