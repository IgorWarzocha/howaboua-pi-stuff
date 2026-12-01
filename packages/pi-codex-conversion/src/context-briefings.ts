import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export const CODEX_CONTEXT_BRIEFING_TYPE = "codex-context-briefing";
const CHANNEL = "@howaboua/pi-codex-conversion/context-briefings/v1";

/** Persist with pi.appendEntry(CODEX_CONTEXT_BRIEFING_TYPE, briefing). IDs and content are immutable. */
export interface CodexContextBriefing {
	protocol: 1;
	id: string;
	owner: string;
	key: string;
	content: string;
}

export type CodexContextBriefingHandler = (
	ctx: ExtensionContext,
	windowId: string | undefined,
	messages?: readonly AgentMessage[],
) => Promise<void>;
type Request =
	| { protocol: 1; action: "available"; available?: boolean }
	| {
			protocol: 1;
			action: "record";
			ctx: ExtensionContext;
			windowId: string | undefined;
			messages?: readonly AgentMessage[] | undefined;
			pending: Promise<void>[];
	  };

/** Callbacks receive selected context at inference admission, before projecting their new entries. */
export function registerCodexContextBriefing(
	pi: ExtensionAPI,
	handler: CodexContextBriefingHandler,
): () => void {
	return pi.events.on(CHANNEL, (value) => {
		const request = value as Request;
		if (request?.protocol === 1 && request.action === "record")
			request.pending.push(
				handler(request.ctx, request.windowId, request.messages),
			);
	});
}

export function hasCodexContextBriefingHost(pi: ExtensionAPI): boolean {
	const request: Request = { protocol: 1, action: "available" };
	pi.events.emit(CHANNEL, request);
	return request.available === true;
}

export function registerCodexContextBriefingHost(pi: ExtensionAPI): () => void {
	return pi.events.on(CHANNEL, (value) => {
		const request = value as Request;
		if (request?.protocol === 1 && request.action === "available")
			request.available = true;
	});
}

export async function recordCodexContextBriefings(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	windowId: string | undefined,
	messages?: readonly AgentMessage[],
): Promise<void> {
	const request: Request = {
		protocol: 1,
		action: "record",
		ctx,
		windowId,
		messages,
		pending: [],
	};
	pi.events.emit(CHANNEL, request);
	await Promise.all(request.pending);
}
