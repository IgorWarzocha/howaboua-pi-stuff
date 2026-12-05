import {
	type ArchiveScope,
	BoardStore,
	type ClosureInput,
	type QueueClaim,
	type SummaryModelSelection,
} from "@howaboua/agent-comms-core";

export async function closeArchiveThread(
	path: string,
	scope: ArchiveScope,
	closure: ClosureInput,
	requestId: string,
	selected: SummaryModelSelection | undefined,
	signal?: AbortSignal,
	claim?: QueueClaim,
) {
	if (!selected) {
		if (claim) throw new Error("Closing a thread requires a summary model");
		const writer = new BoardStore(path, true, [], scope.boardId);
		try {
			return writer.commitArchiveClosureWithoutSummary(
				scope,
				closure,
				requestId,
			);
		} finally {
			writer.close();
		}
	}
	const reader = new BoardStore(path, false);
	let prepared: ReturnType<BoardStore["prepareArchiveClosure"]>;
	try {
		prepared = reader.prepareArchiveClosure(scope, closure, requestId, claim);
	} finally {
		reader.close();
	}
	if ("replay" in prepared) return prepared.replay;

	// No SQLite transaction or connection is kept open while waiting for Pi.
	const { snapshot } = prepared;
	const { summarizeWithPi } = await import("./pi-summary.ts");
	const generated = await summarizeWithPi(snapshot.content, selected, signal);
	signal?.throwIfAborted();
	const writer = new BoardStore(path, true, [], scope.boardId);
	try {
		return writer.commitArchiveClosure(
			scope,
			closure,
			requestId,
			snapshot,
			generated,
			claim,
		);
	} finally {
		writer.close();
	}
}
