import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export const CODEX_AGENT_RELATIONSHIP_AVAILABLE =
	"pi-codex:agent-relationship:available";
export const CODEX_AGENT_RELATIONSHIP_REQUEST =
	"pi-codex:agent-relationship:request";

/** Parent linkage and classification are independent of context sharing. */
export interface CodexAgentRelationship {
	parentThreadId?: string;
	subagentKind?: string;
	/** Optional routing affinity, not a native thread or shared-history identity. */
	cacheAffinityId?: string;
}

export interface CodexAgentRelationshipService {
	protocol: 1;
	bind(ctx: ExtensionContext, input: unknown): CodexAgentRelationship;
	cacheAffinityId(ctx: ExtensionContext): string;
}

export function parseCodexAgentRelationship(
	input: unknown,
): CodexAgentRelationship {
	if (!input || typeof input !== "object")
		throw new Error("Invalid Codex agent relationship");
	const value = input as CodexAgentRelationship;
	for (const field of [
		value.parentThreadId,
		value.subagentKind,
		value.cacheAffinityId,
	]) {
		if (
			field !== undefined &&
			(typeof field !== "string" || !/^[\x21-\x7e]+$/.test(field))
		)
			throw new Error("Invalid Codex agent relationship");
	}
	if (value.cacheAffinityId && value.cacheAffinityId.length > 64)
		throw new Error("Codex cache affinity must not exceed 64 characters");
	if (!value.parentThreadId && !value.subagentKind && !value.cacheAffinityId)
		throw new Error("Empty Codex agent relationship");
	return {
		...(value.parentThreadId ? { parentThreadId: value.parentThreadId } : {}),
		...(value.subagentKind ? { subagentKind: value.subagentKind } : {}),
		...(value.cacheAffinityId
			? { cacheAffinityId: value.cacheAffinityId }
			: {}),
	};
}

function isRelationshipService(
	input: unknown,
): input is CodexAgentRelationshipService {
	const candidate = input as Partial<CodexAgentRelationshipService> | undefined;
	return Boolean(
		candidate?.protocol === 1 &&
		typeof candidate.bind === "function" &&
		typeof candidate.cacheAffinityId === "function",
	);
}

/** Subscribe to the live Codex provider's agent-relationship service across load orders. */
export function connectCodexAgentRelationships(pi: ExtensionAPI): {
	readonly service: CodexAgentRelationshipService | undefined;
	dispose(): void;
} {
	let service: CodexAgentRelationshipService | undefined;
	const off = pi.events.on(CODEX_AGENT_RELATIONSHIP_AVAILABLE, (input) => {
		if (isRelationshipService(input)) service = input;
	});
	pi.events.emit(CODEX_AGENT_RELATIONSHIP_REQUEST, { protocol: 1 });
	return {
		get service() {
			return service;
		},
		dispose() {
			off();
			service = undefined;
		},
	};
}

/** Discover the live session's optional Codex relationship service at the point of use. */
export function discoverCodexAgentRelationships(
	pi: ExtensionAPI,
): CodexAgentRelationshipService | undefined {
	let service: CodexAgentRelationshipService | undefined;
	const off = pi.events.on(CODEX_AGENT_RELATIONSHIP_AVAILABLE, (input) => {
		if (isRelationshipService(input)) service = input;
	});
	try {
		pi.events.emit(CODEX_AGENT_RELATIONSHIP_REQUEST, { protocol: 1 });
		return service;
	} finally {
		off();
	}
}
