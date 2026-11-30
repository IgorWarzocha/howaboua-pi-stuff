import { randomUUID } from "node:crypto";

// Existing persisted carrier metadata, read by the optional Codex provider.
const DEVELOPER_MESSAGE_DETAILS =
	"@howaboua/pi-codex-conversion/developer-message";

/** Annotate an already-owned chronological entry without sending or changing it. */
export function annotateDeveloperMessage<T extends { details?: unknown }>(
	message: T,
): T {
	const details = message.details;
	if (!details || typeof details !== "object" || Array.isArray(details))
		throw new Error(
			"Context reminder could not be delivered. Reload Pi and try again.",
		);
	return {
		...message,
		details: {
			...details,
			[DEVELOPER_MESSAGE_DETAILS]: { protocol: 1, id: randomUUID() },
		},
	};
}
