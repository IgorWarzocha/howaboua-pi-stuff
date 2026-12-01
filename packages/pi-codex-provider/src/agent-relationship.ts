import { isDeepStrictEqual } from "node:util";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { ProviderHeaders } from "@earendil-works/pi-ai";
import {
	CODEX_AGENT_RELATIONSHIP_AVAILABLE,
	CODEX_AGENT_RELATIONSHIP_REQUEST,
	parseCodexAgentRelationship,
	type CodexAgentRelationship,
	type CodexAgentRelationshipService,
} from "@howaboua/pi-codex-wire/agent-relationship";
import { addCodexCacheAffinity } from "./providers/openai-codex/headers.ts";

export type { CodexAgentRelationship };

const RELATIONSHIP_ENTRY = "codex-agent-relationship";
const PARENT_HEADER = "x-codex-parent-thread-id";
const SUBAGENT_HEADER = "x-openai-subagent";
const TURN_METADATA = "x-codex-turn-metadata";

export function registerCodexAgentRelationships(pi: ExtensionAPI): () => void {
	const service: CodexAgentRelationshipService = {
		protocol: 1,
		bind: (ctx, input) => bindCodexAgentRelationship(pi, ctx, input),
		cacheAffinityId: (ctx) =>
			codexAgentRelationship(ctx)?.cacheAffinityId ??
			ctx.sessionManager.getSessionId(),
	};
	const offer = () =>
		pi.events.emit(CODEX_AGENT_RELATIONSHIP_AVAILABLE, service);
	const off = pi.events.on(CODEX_AGENT_RELATIONSHIP_REQUEST, offer);
	offer();
	return off;
}

export function codexAgentRelationship(
	ctx: Pick<ExtensionContext, "sessionManager">,
): CodexAgentRelationship | undefined {
	let relationship: CodexAgentRelationship | undefined;
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type !== "custom" || entry.customType !== RELATIONSHIP_ENTRY)
			continue;
		const value = entry.data as { threadId?: unknown } | undefined;
		// Resume preserves the native thread; forks do not inherit worker classification.
		if (value?.threadId !== ctx.sessionManager.getSessionId()) continue;
		if (relationship)
			throw new Error("Conflicting persisted Codex agent relationships");
		relationship = parseCodexAgentRelationship(value);
	}
	return relationship;
}

function bindCodexAgentRelationship(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	input: unknown,
): CodexAgentRelationship {
	const relationship = parseCodexAgentRelationship(input);
	if (relationship.parentThreadId === ctx.sessionManager.getSessionId())
		throw new Error("An agent cannot be its own parent");
	const current = codexAgentRelationship(ctx);
	if (current) {
		if (!isDeepStrictEqual(current, relationship))
			throw new Error("An existing agent relationship cannot be rebound");
		return current;
	}
	if (!ctx.isIdle())
		throw new Error("Agent relationship requires an idle Pi session");
	pi.appendEntry(RELATIONSHIP_ENTRY, {
		...relationship,
		threadId: ctx.sessionManager.getSessionId(),
	});
	return relationship;
}

export function relationshipTurnMetadata(
	ctx: Pick<ExtensionContext, "sessionManager">,
): Record<string, string> {
	const relationship = codexAgentRelationship(ctx);
	return {
		...(relationship?.parentThreadId
			? { parent_thread_id: relationship.parentThreadId }
			: {}),
		...(relationship?.subagentKind
			? { subagent_kind: relationship.subagentKind }
			: {}),
	};
}

export function rewriteRelationshipHeaders(
	headers: ProviderHeaders,
	ctx: ExtensionContext,
	includeCacheAffinity = true,
): void {
	const relationship = codexAgentRelationship(ctx);
	if (relationship?.parentThreadId)
		headers[PARENT_HEADER] = relationship.parentThreadId;
	if (relationship?.subagentKind)
		headers[SUBAGENT_HEADER] = relationship.subagentKind;
	if (includeCacheAffinity)
		addCodexCacheAffinity(headers, relationship?.cacheAffinityId);
	if (relationship)
		headers[TURN_METADATA] = mergeTurnMetadata(headers[TURN_METADATA], ctx);
}

function mergeTurnMetadata(existing: unknown, ctx: ExtensionContext): string {
	const metadata: unknown =
		typeof existing === "string" ? JSON.parse(existing) : {};
	if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
		throw new Error("Invalid Codex turn metadata");
	return JSON.stringify({ ...metadata, ...relationshipTurnMetadata(ctx) });
}

export function rewriteRelationshipPayload(
	payload: unknown,
	ctx: ExtensionContext,
	includeCacheAffinity = true,
): unknown {
	const relationship = codexAgentRelationship(ctx);
	if (
		!relationship ||
		!payload ||
		typeof payload !== "object" ||
		Array.isArray(payload)
	)
		return payload;
	const body = payload as Record<string, unknown>;
	const existing = body["client_metadata"];
	const metadata =
		existing && typeof existing === "object" && !Array.isArray(existing)
			? (existing as Record<string, unknown>)
			: {};
	return {
		...body,
		...(includeCacheAffinity && relationship.cacheAffinityId
			? { prompt_cache_key: relationship.cacheAffinityId }
			: {}),
		client_metadata: {
			...metadata,
			[TURN_METADATA]: mergeTurnMetadata(metadata[TURN_METADATA], ctx),
			...(relationship.parentThreadId
				? { [PARENT_HEADER]: relationship.parentThreadId }
				: {}),
			...(relationship.subagentKind
				? { [SUBAGENT_HEADER]: relationship.subagentKind }
				: {}),
		},
	};
}
