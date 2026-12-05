import type {
	ExtensionAPI,
	ExtensionContext,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	customDeveloperMessageMetadata,
	isCodexDeveloperMessageDetails,
	type CodexDeveloperCustomMessage,
} from "./contract.js";

// Accepted entries are durable even when the session is resumed without its original provider.
export const PENDING_DEVELOPER_MESSAGE_TYPE = "codex-pending-developer-message";

export function restorePendingDeveloperMessages(
	pi: ExtensionAPI,
	event: SessionStartEvent,
	ctx: ExtensionContext,
): void {
	// Pi reloads extensions in place and retains nextTurn. A replacement
	// AgentSession has an empty queue; recover accepted, unconsumed entries.
	const entries = ctx.sessionManager.getEntries();
	const pending = entries.flatMap((entry) =>
		entry.type === "custom" &&
		entry.customType === PENDING_DEVELOPER_MESSAGE_TYPE
			? [readPendingDeveloperMessage(entry.data)]
			: [],
	);
	const delivered = new Set(
		entries.flatMap((entry) =>
			entry.type === "custom_message" ? [developerMessageId(entry)] : [],
		),
	);
	const queued = new Set(
		pending
			.filter((data) => data.queued)
			.map((data) => developerMessageId(data.message)),
	);
	let restored = false;
	for (const data of pending) {
		const id = developerMessageId(data.message);
		if (
			data.sessionId !== ctx.sessionManager.getSessionId() ||
			delivered.has(id) ||
			(event.reason === "reload" && queued.has(id))
		)
			continue;
		pi.sendMessage(data.message, {
			deliverAs: "nextTurn",
			triggerTurn: false,
		});
		delivered.add(id);
		if (!data.queued)
			pi.appendEntry(PENDING_DEVELOPER_MESSAGE_TYPE, {
				...data,
				protocol: 1,
				queued: true,
			});
		restored = true;
	}
	if (restored)
		ctx.ui.notify(
			"Pending developer messages restored. Send a message to continue.",
			"warning",
		);
}

function developerMessageId(message: {
	customType: string;
	details?: unknown;
}): string | undefined {
	const metadata =
		message.customType === CODEX_DEVELOPER_MESSAGE_TYPE
			? message.details
			: customDeveloperMessageMetadata(message.details);
	return isCodexDeveloperMessageDetails(metadata) ? metadata.id : undefined;
}

function readPendingDeveloperMessage(value: unknown): {
	sessionId: string;
	message: CodexDeveloperCustomMessage;
	queued: boolean;
} {
	if (
		value &&
		typeof value === "object" &&
		"protocol" in value &&
		value.protocol === 1 &&
		"sessionId" in value &&
		typeof value.sessionId === "string" &&
		"message" in value &&
		value.message &&
		typeof value.message === "object"
	) {
		const message = value.message as CodexDeveloperCustomMessage;
		if (
			typeof message.customType === "string" &&
			message.customType.trim() &&
			typeof message.content === "string" &&
			message.content.trim() &&
			typeof message.display === "boolean" &&
			developerMessageId(message)
		)
			return {
				sessionId: value.sessionId,
				message,
				queued: !("queued" in value) || value.queued !== false,
			};
	}
	throw new Error("Stored pending developer message is invalid");
}
