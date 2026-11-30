import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

const AVAILABLE = "pi-codex:agent-relationship:available";
const REQUEST = "pi-codex:agent-relationship:request";

export interface CodexAgentRelationshipService {
	protocol: 1;
	bind(ctx: ExtensionContext, input: unknown): unknown;
	cacheAffinityId(ctx: ExtensionContext): string;
}

/** Discover the live session's optional owner at the point of use. */
export function discoverCodexAgentRelationships(
	pi: ExtensionAPI,
): CodexAgentRelationshipService | undefined {
	let service: CodexAgentRelationshipService | undefined;
	const off = pi.events.on(AVAILABLE, (input) => {
		const candidate = input as
			| Partial<CodexAgentRelationshipService>
			| undefined;
		if (
			candidate?.protocol === 1 &&
			typeof candidate.bind === "function" &&
			typeof candidate.cacheAffinityId === "function"
		)
			service = candidate as CodexAgentRelationshipService;
	});
	try {
		pi.events.emit(REQUEST, { protocol: 1 });
		return service;
	} finally {
		off();
	}
}
