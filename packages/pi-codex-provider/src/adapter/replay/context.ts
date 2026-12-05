import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ProviderState } from "../state.ts";
import {
	hasPortableNativeCompactionSummary,
	isNativeCompactionEntry,
	type NativeCompactionEntry,
	OPAQUE_CHECKPOINT_REQUIRES_ADAPTER,
} from "../compaction/types.ts";

/** Resolve checkpoint provenance from Pi's effective summary, never a Notes marker. */
export async function captureNativeCompactionContext(
	messages: readonly AgentMessage[],
	ctx: ExtensionContext,
	state: ProviderState,
	canReplay: (entry: NativeCompactionEntry) => Promise<boolean>,
): Promise<void> {
	state.replayCompaction = undefined;
	const summary = messages.find(
		(message) => message.role === "compactionSummary",
	);
	if (!summary || summary.role !== "compactionSummary") return;
	const candidates = ctx.sessionManager
		.getEntries()
		.filter(
			(entry): entry is NativeCompactionEntry =>
				entry.type === "compaction" &&
				entry.summary === summary.summary &&
				entry.tokensBefore === summary.tokensBefore &&
				Date.parse(entry.timestamp) === summary.timestamp &&
				isNativeCompactionEntry(entry),
		);
	if (candidates.length > 1)
		throw new Error(
			"The active native checkpoint has ambiguous session provenance; select its original branch before continuing",
		);
	const entry = candidates[0];
	if (
		entry &&
		!hasPortableNativeCompactionSummary(entry) &&
		!(await canReplay(entry))
	)
		throw new Error(OPAQUE_CHECKPOINT_REQUIRES_ADAPTER);
	if (entry)
		state.replayCompaction = {
			sessionId: ctx.sessionManager.getSessionId(),
			entryId: entry.id,
		};
}
