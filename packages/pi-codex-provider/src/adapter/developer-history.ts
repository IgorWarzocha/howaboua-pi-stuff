import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
	buildSessionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
	projectChronologicalDeveloperEntry,
	projectDeveloperHistory,
} from "@howaboua/pi-codex-wire/developer-history";
import {
	CODEX_REASONING_UPDATE_TYPE,
	readCodexReasoningUpdate,
} from "./reasoning-updates.ts";

const REASONING_ENTRY_TYPES = new Set<string>([CODEX_REASONING_UPDATE_TYPE]);

function projectReasoningUpdateEntry(entry: SessionEntry): SessionEntry {
	if (
		entry.type !== "custom" ||
		entry.customType !== CODEX_REASONING_UPDATE_TYPE
	)
		return entry;
	const update = readCodexReasoningUpdate(entry.data);
	return {
		...entry,
		type: "custom_message",
		content: `Reasoning effort: ${update.effort}`,
		display: false,
		details: update,
	};
}

export function projectCodexDeveloperEntry(entry: SessionEntry): SessionEntry {
	if (
		entry.type === "custom" &&
		entry.customType === CODEX_REASONING_UPDATE_TYPE
	)
		return projectReasoningUpdateEntry(entry);
	return projectChronologicalDeveloperEntry(entry);
}

/** Rehydrate bookkeeping only in model context; leave Pi's tree and stored entries intact. */
export function projectCodexDeveloperHistory(
	entries: readonly SessionEntry[],
	messages?: readonly AgentMessage[],
	leafId?: string | null,
): AgentMessage[] {
	return projectDeveloperHistory(
		entries,
		{
			buildSessionContext,
			extraEntryTypes: REASONING_ENTRY_TYPES,
			projectExtraEntry: projectReasoningUpdateEntry,
			retireBeforeCompaction: {
				customType: CODEX_REASONING_UPDATE_TYPE,
				getId: (data) => readCodexReasoningUpdate(data).id,
			},
		},
		messages,
		leafId,
	);
}
