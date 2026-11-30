import { randomUUID } from "node:crypto";
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import { admitCustomTurn } from "./custom-turn-admission.ts";
import {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	CUSTOM_DEVELOPER_DETAILS_KEY,
	isDeveloperMessageRequest,
	type CodexDeveloperMessageDetails,
} from "./contract.ts";

import {
	PENDING_DEVELOPER_MESSAGE_TYPE,
	restorePendingDeveloperMessages,
} from "./journal.ts";

interface DeveloperMessageBrokerPolicy {
	isActive(ctx: ExtensionContext): boolean;
	ownsDelivery(): boolean;
}

export function createDeveloperMessageBroker(
	pi: ExtensionAPI,
	{ isActive, ownsDelivery }: DeveloperMessageBrokerPolicy,
) {
	let currentContext: ExtensionContext | undefined;
	let registered = true;
	const start = (event: SessionStartEvent, ctx: ExtensionContext) => {
		if (!registered) return;
		currentContext = ctx;
		if (ownsDelivery()) restorePendingDeveloperMessages(pi, event, ctx);
	};
	const deliver = (value: unknown) => {
		if (
			!registered ||
			!ownsDelivery() ||
			!isDeveloperMessageRequest(value) ||
			value.outcome
		)
			return;
		const ctx = currentContext;
		if (!ctx || !isActive(ctx)) {
			value.outcome = {
				ok: false,
				reason: "unavailable",
				error: "Pi Codex developer messages require an active Responses route",
			};
			return;
		}
		try {
			const metadata: CodexDeveloperMessageDetails = {
				protocol: 1,
				id: randomUUID(),
			};
			const deferred = value.options?.deliverAs === "nextTurn";
			const message = value.message
				? {
						...value.message,
						details: {
							...value.message.details,
							[CUSTOM_DEVELOPER_DETAILS_KEY]: metadata,
						},
					}
				: {
						customType: CODEX_DEVELOPER_MESSAGE_TYPE,
						content: value.content,
						display: true,
						details: metadata,
					};
			// nextTurn only queues context, even when the caller also sets triggerTurn.
			const preparation =
				!deferred && value.options?.triggerTurn
					? admitCustomTurn(pi, ctx)
					: undefined;
			if (deferred || preparation) {
				// Journal metadata is not conversation: it cannot stale Notes before admission.
				pi.appendEntry(PENDING_DEVELOPER_MESSAGE_TYPE, {
					protocol: 1,
					sessionId: ctx.sessionManager.getSessionId(),
					message,
					queued: deferred,
				});
			}
			if (preparation) {
				const sessionId = ctx.sessionManager.getSessionId();
				void preparation
					.then(() => {
						if (
							currentContext !== ctx ||
							!ownsDelivery() ||
							ctx.sessionManager.getSessionId() !== sessionId
						)
							throw new Error("Session changed before message delivery");
						pi.sendMessage<object>(message, value.options);
					})
					.catch((error) => {
						// A replacement owner restores the durable message; old ctx is invalid.
						if (currentContext === ctx)
							ctx.ui.notify(
								`Message remains pending: ${String(error)}. Retry rollover or reload the session.`,
								"error",
							);
					});
			} else
				pi.sendMessage<object>(
					message,
					deferred
						? { ...value.options, triggerTurn: false, deliverAs: "nextTurn" }
						: value.options,
				);
			value.outcome = { ok: true };
		} catch (error) {
			value.outcome = {
				ok: false,
				reason: "delivery",
				error: error instanceof Error ? error.message : String(error),
			};
		}
	};
	return {
		start,
		deliver,
		dispose() {
			registered = false;
			currentContext = undefined;
		},
	};
}
