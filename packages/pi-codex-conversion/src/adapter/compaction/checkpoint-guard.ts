import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type {
	CompactionEntry,
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";

const OPAQUE_SAFETY_CHANNEL = "pi-codex-provider:opaque-checkpoint-route:v1";
const NATIVE_CHECKPOINT_SUMMARY = "[OpenAI native compaction checkpoint]";
const OPAQUE_CHECKPOINT_REQUIRES_ADAPTER =
	"This branch has an encrypted Codex checkpoint. Enable Pi Codex Provider on the compatible route, then convert it to a Pi summary before continuing here.";

interface OpaqueCheckpointRouteLookup {
	protocol: 1;
	ctx: ExtensionContext;
	checkpoint: CompactionEntry;
	claim(check: () => Promise<boolean>): void;
}

function isNativeCheckpoint(
	entry: SessionEntry | undefined,
): entry is CompactionEntry {
	if (entry?.type !== "compaction") return false;
	const details: unknown = entry.details;
	return (
		typeof details === "object" &&
		details !== null &&
		"strategy" in details &&
		(details.strategy === "openai-responses-compaction-v2" ||
			details.strategy === "openai-native-compact-v1")
	);
}

export function findLatestCompactionEntry(
	entries: readonly SessionEntry[],
): CompactionEntry | undefined {
	return entries.findLast((entry) => entry.type === "compaction");
}

/** Inspect the effective summary, including archived Notes checkpoints. */
export function findEffectiveNativeCheckpoint(
	messages: readonly AgentMessage[],
	ctx: ExtensionContext,
): CompactionEntry | undefined {
	const summary = messages.find(
		(message) => message.role === "compactionSummary",
	);
	if (summary?.role !== "compactionSummary") return undefined;
	const candidates = ctx.sessionManager
		.getEntries()
		.filter(
			(entry): entry is CompactionEntry =>
				isNativeCheckpoint(entry) &&
				entry.summary === summary.summary &&
				entry.tokensBefore === summary.tokensBefore &&
				Date.parse(entry.timestamp) === summary.timestamp,
		);
	if (candidates.length > 1)
		throw new Error(
			"The active native checkpoint has ambiguous session provenance; select its original branch before continuing",
		);
	return candidates[0];
}

export async function assertOpaqueCheckpointRoute(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	checkpoint: CompactionEntry | undefined,
): Promise<void> {
	if (
		!isNativeCheckpoint(checkpoint) ||
		(checkpoint.summary.trim() &&
			checkpoint.summary !== NATIVE_CHECKPOINT_SUMMARY)
	)
		return;
	let check: (() => Promise<boolean>) | undefined;
	pi.events.emit(OPAQUE_SAFETY_CHANNEL, {
		protocol: 1,
		ctx,
		checkpoint,
		claim: (eligible) => {
			check = eligible;
		},
	} satisfies OpaqueCheckpointRouteLookup);
	if (!(await check?.())) throw new Error(OPAQUE_CHECKPOINT_REQUIRES_ADAPTER);
}
