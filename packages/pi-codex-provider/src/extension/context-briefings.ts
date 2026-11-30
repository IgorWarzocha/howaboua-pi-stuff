import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const BRIEFING_CHANNEL = "@howaboua/pi-codex-conversion/context-briefings/v1";

export function registerProviderContextBriefingHost(
	pi: ExtensionAPI,
	isToolkitLoaded: () => boolean,
): () => void {
	return pi.events.on(BRIEFING_CHANNEL, (value) => {
		const request = value as
			| { protocol?: unknown; action?: unknown; available?: boolean }
			| undefined;
		if (
			request?.protocol === 1 &&
			request.action === "available" &&
			!isToolkitLoaded()
		)
			request.available = true;
	});
}

/** Record before provider-only projection. With toolkit loaded it runs the same admission. */
export async function recordProviderContextBriefings(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	messages: readonly AgentMessage[],
): Promise<void> {
	const pending: Promise<void>[] = [];
	pi.events.emit(BRIEFING_CHANNEL, {
		protocol: 1,
		action: "record",
		ctx,
		windowId: undefined,
		messages,
		pending,
	});
	await Promise.all(pending);
}
