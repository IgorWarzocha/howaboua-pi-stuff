import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
	buildSessionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
	isChronologicalDeveloperEntryType,
	projectDeveloperHistory,
} from "@howaboua/pi-codex-wire/developer-history";
import { REMOTE_DELIVERY_MESSAGE } from "../tools/code-mode/protected-delivery-protocol.ts";
import {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	customDeveloperMessageMetadata,
	isCodexDeveloperMessageDetails,
} from "../developer-messages.ts";

/** Rehydrate bookkeeping only in model context; leave Pi's tree and stored entries intact. */
export function projectCodexDeveloperHistory(
	entries: readonly SessionEntry[],
	messages?: readonly AgentMessage[],
	leafId?: string | null,
): AgentMessage[] {
	return projectDeveloperHistory(
		entries,
		{ buildSessionContext },
		messages,
		leafId,
	);
}

export function getChronologicalDeveloperNotice(
	message: Extract<AgentMessage, { role: "custom" }>,
): { id: string; content: string } | undefined {
	const metadata = customDeveloperMessageMetadata(message.details);
	if (
		metadata === undefined &&
		message.customType !== CODEX_DEVELOPER_MESSAGE_TYPE &&
		!isChronologicalDeveloperEntryType(message.customType)
	)
		return undefined;
	const details = metadata ?? message.details;
	if (
		typeof message.content !== "string" ||
		!message.content.trim() ||
		!isCodexDeveloperMessageDetails(details)
	)
		throw new Error("Malformed persisted Codex developer message");
	return { id: details.id, content: message.content };
}

// On unsupported routes, keep ordinary notices in place and omit provider-only entries.
export function filterUnsupportedCodexDeveloperMessages(
	message: AgentMessage,
): boolean {
	return (
		message.role !== "custom" ||
		(message.customType !== REMOTE_DELIVERY_MESSAGE &&
			(message.customType !== "codex-reasoning-update" ||
				customDeveloperMessageMetadata(message.details) !== undefined))
	);
}
