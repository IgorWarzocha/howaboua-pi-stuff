import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
	buildSessionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { REMOTE_DELIVERY_MESSAGE } from "../tools/code-mode/protected-delivery-protocol.ts";
import {
	CODEX_CURRENT_TIME_REMINDER_TYPE,
	projectCurrentTimeReminder,
} from "./current-time-reminder.ts";
import {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	customDeveloperMessageMetadata,
	isCodexDeveloperMessageDetails,
} from "../developer-messages.ts";
import {
	CODEX_TOOLKIT_UPDATE_TYPE,
	projectToolkitUpdate,
} from "./code-mode/toolkit-updates.ts";
import {
	isBindingStatusType,
	projectBindingStatusEntry,
} from "./binding-status.ts";
import {
	CODEX_CONTEXT_BRIEFING_TYPE,
	projectCodexContextBriefing,
} from "../context-briefings.ts";

export function projectCodexDeveloperEntry(entry: SessionEntry): SessionEntry {
	if (
		entry.type === "custom" &&
		entry.customType === CODEX_CONTEXT_BRIEFING_TYPE
	)
		return projectCodexContextBriefing(entry);
	if (entry.type === "custom" && isBindingStatusType(entry.customType))
		return projectBindingStatusEntry(entry);
	if (entry.type === "custom" && entry.customType === CODEX_TOOLKIT_UPDATE_TYPE)
		return projectToolkitUpdate(entry);
	return projectCurrentTimeReminder(entry);
}

/** Rehydrate bookkeeping only in model context; leave Pi's tree and stored entries intact. */
export function projectCodexDeveloperHistory(
	entries: readonly SessionEntry[],
	messages?: readonly AgentMessage[],
	leafId?: string | null,
): AgentMessage[] {
	// Without virtual bookkeeping, external context edits need no reconstruction.
	if (
		messages &&
		!entries.some(
			(entry) =>
				entry.type === "custom" && isVirtualCustomType(entry.customType),
		)
	)
		return [...messages];
	const byId = new Map<string, SessionEntry>();
	const virtualIds = new Set<string>();
	const projectedEntries = entries.map((entry): SessionEntry => {
		const projected = projectCodexDeveloperEntry(entry);
		byId.set(projected.id, projected);
		if (
			projected !== entry &&
			projected.type === "custom_message" &&
			isCodexDeveloperMessageDetails(projected.details)
		)
			virtualIds.add(projected.details.id);
		return projected;
	});
	if (messages && virtualIds.size === 0) return [...messages];
	// The SDK traverses the same index twice. Reuse this operation's index, now
	// pointing at projected entries, rather than rebuilding it for each traversal.
	const reconstructed = buildSessionContext(
		projectedEntries,
		leafId,
		byId,
	).messages;
	// Pi's initial prompt must lead the transcript; only virtual bookkeeping may precede it in storage.
	const headSystemIndex = reconstructed.findIndex(
		(message) => message.role === "system",
	);
	if (
		headSystemIndex > 0 &&
		reconstructed.slice(0, headSystemIndex).every(isVirtualMessage)
	) {
		reconstructed.unshift(...reconstructed.splice(headSystemIndex, 1));
	}
	if (!messages) return reconstructed;
	// Preserve other extensions' message edits and additions. Insert metadata at its
	// persisted position, before the next surviving message or after the final one.
	const positions = new Map<string, number[]>();
	messages.forEach((message, index) => {
		const key = messageKey(message);
		const indices = positions.get(key) ?? [];
		indices.push(index);
		positions.set(key, indices);
	});
	const insertions = new Map<number, AgentMessage[]>();
	let pending: AgentMessage[] = [];
	const firstConversation = reconstructed.find(
		(message) => message.role !== "system" && !isVirtualMessage(message),
	);
	let anchorSurvives =
		!firstConversation || positions.has(messageKey(firstConversation));
	const leadingSystem = messages[0]?.role === "system";
	const insertPending = (index: number) => {
		if (!pending.length) return;
		// Pi reads the prompt and initial tools from index 0, even when bookkeeping predates that system entry.
		const position = leadingSystem && index === 0 ? 1 : index;
		insertions.set(position, [...(insertions.get(position) ?? []), ...pending]);
		pending = [];
	};
	let last = -1;
	for (const message of reconstructed) {
		const index = positions.get(messageKey(message))?.shift();
		if (index !== undefined) {
			insertPending(index);
			last = index;
			if (message.role !== "system" && !isVirtualMessage(message))
				anchorSurvives = true;
		} else if (
			isVirtualMessage(message) &&
			isCodexDeveloperMessageDetails(message.details) &&
			virtualIds.has(message.details.id)
		) {
			if (anchorSurvives) pending.push(message);
		} else if (message.role !== "system") {
			// Bookkeeping follows its conversation, not raw JSONL. A context filter
			// that removed that span must not have its old notices reinserted here.
			anchorSurvives = false;
			pending = [];
		}
	}
	insertPending(last + 1);
	const result: AgentMessage[] = [];
	for (let index = 0; index < messages.length; index++) {
		const inserted = insertions.get(index);
		if (inserted) for (const message of inserted) result.push(message);
		result.push(messages[index]!);
	}
	for (const message of insertions.get(messages.length) ?? [])
		result.push(message);
	return result;
}

function messageKey(message: AgentMessage): string {
	return JSON.stringify([
		message.role,
		message.timestamp,
		message.role === "custom"
			? isVirtualMessage(message) &&
				isCodexDeveloperMessageDetails(message.details)
				? message.details.id
				: message.customType
			: message.role === "toolResult"
				? message.toolCallId
				: undefined,
	]);
}

function isVirtualMessage(
	message: AgentMessage,
): message is Extract<AgentMessage, { role: "custom" }> {
	return message.role === "custom" && isVirtualCustomType(message.customType);
}

function isVirtualCustomType(customType: string): boolean {
	return (
		customType === CODEX_CONTEXT_BRIEFING_TYPE ||
		customType === CODEX_CURRENT_TIME_REMINDER_TYPE ||
		customType === CODEX_TOOLKIT_UPDATE_TYPE ||
		isBindingStatusType(customType)
	);
}

export function getChronologicalDeveloperNotice(
	message: Extract<AgentMessage, { role: "custom" }>,
): { id: string; content: string } | undefined {
	const metadata = customDeveloperMessageMetadata(message.details);
	if (
		metadata === undefined &&
		message.customType !== CODEX_DEVELOPER_MESSAGE_TYPE &&
		!isVirtualCustomType(message.customType)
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
