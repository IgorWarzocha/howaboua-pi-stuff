import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	CUSTOM_DEVELOPER_DETAILS_KEY,
	CUSTOM_DEVELOPER_MESSAGE_CHANNEL,
	DEVELOPER_MESSAGE_CHANNEL,
	registerDeveloperMessageHost,
	validateCustomMessage,
	validateOptions,
	type CodexDeveloperCustomMessage,
	type CodexDeveloperMessageOptions,
	type CodexDeveloperMessageRequest,
} from "@howaboua/pi-codex-wire/developer-delivery";
export {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	customDeveloperMessageMetadata,
	isCodexDeveloperMessageDetails,
	type CodexDeveloperCustomMessage,
	type CodexDeveloperMessageDelivery,
	type CodexDeveloperMessageDetails,
	type CodexDeveloperMessageOptions,
	type CodexDeveloperMessageRequest,
} from "@howaboua/pi-codex-wire/developer-delivery";
export {
	CODEX_CONTEXT_BRIEFING_TYPE,
	registerCodexContextBriefing,
	hasCodexContextBriefingHost,
	type CodexContextBriefing,
	type CodexContextBriefingHandler,
} from "./context-briefings.js";

/** Annotate a boundary entry without sending or starting a turn. */
export function withCodexDeveloperMessageDetails<
	T extends { details?: unknown },
>(message: T): T {
	const details = message.details;
	if (!details || typeof details !== "object" || Array.isArray(details))
		throw new Error(
			"Context reminder could not be delivered. Reload Pi and try again.",
		);
	return {
		...message,
		details: {
			...details,
			[CUSTOM_DEVELOPER_DETAILS_KEY]: { protocol: 1, id: randomUUID() },
		},
	};
}

export function sendCodexDeveloperMessage(
	pi: ExtensionAPI,
	content: string,
	options?: CodexDeveloperMessageOptions,
): void {
	const outcome = dispatchCodexDeveloperMessage(pi, content, options);
	if (!outcome.ok) throw new Error(outcome.error);
}

export function trySendCodexDeveloperMessage(
	pi: ExtensionAPI,
	content: string,
	options?: CodexDeveloperMessageOptions,
): boolean {
	const outcome = dispatchCodexDeveloperMessage(pi, content, options);
	if (outcome.ok) return true;
	if (outcome.reason === "unavailable") return false;
	throw new Error(outcome.error);
}

/** Preserve caller rendering and detail fields; false means nothing was sent. */
export function trySendCodexDeveloperCustomMessage(
	pi: ExtensionAPI,
	message: CodexDeveloperCustomMessage,
	options?: CodexDeveloperMessageOptions,
): boolean {
	validateCustomMessage(message);
	const outcome = dispatchCodexDeveloperMessage(
		pi,
		message.content,
		options,
		message,
	);
	if (outcome.ok) return true;
	if (outcome.reason === "unavailable") return false;
	throw new Error(outcome.error);
}

function dispatchCodexDeveloperMessage(
	pi: ExtensionAPI,
	content: string,
	options: CodexDeveloperMessageOptions | undefined,
	message?: CodexDeveloperCustomMessage,
): NonNullable<CodexDeveloperMessageRequest["outcome"]> {
	if (typeof content !== "string" || content.trim() === "")
		throw new Error("Codex developer message content cannot be empty");
	validateOptions(options);
	const request: CodexDeveloperMessageRequest = {
		protocol: 1,
		content,
		...(options ? { options } : {}),
		...(message ? { message } : {}),
	};
	pi.events.emit(
		message ? CUSTOM_DEVELOPER_MESSAGE_CHANNEL : DEVELOPER_MESSAGE_CHANNEL,
		request,
	);
	return (
		request.outcome ?? {
			ok: false,
			reason: "unavailable",
			error: "Pi Codex developer messages are unavailable",
		}
	);
}

/** Host delivery when no Codex extension is loaded; otherwise contribute an admission policy. */
export function registerCodexDeveloperMessageBroker(
	pi: ExtensionAPI,
	isActive: () => boolean,
): () => void {
	return registerDeveloperMessageHost(pi, { kind: "legacy", isActive });
}
