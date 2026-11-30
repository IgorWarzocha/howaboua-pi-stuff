import { existsSync } from "node:fs";
import { agentPath, MUTATIONS, type PiBoardParams } from "./contract.ts";
import { checkMutationBudget, emptyBoardResult } from "./response.ts";
import { SESSION_REF } from "./session-inbox.ts";
import { BoardStore, validateMutation } from "./store.ts";

/** The loaded Pi owner verifies these fields before crossing this boundary. */
export interface PiBoardBinding {
	boardId: string;
	rootSessionId: string;
	ownerFolder: string;
	sessionId: string;
	agentName: string;
	legacyAgentName?: string;
	databasePath: string;
}

export function readPiSubscribedUpdates(
	caller: PiBoardBinding,
	seen: string[],
	aliases: [string, string][] = [],
) {
	if (!existsSync(caller.databasePath)) return [];
	const store = new BoardStore(caller.databasePath, false, aliases);
	try {
		const identities = JSON.stringify(store.agentIdentities(caller.agentName));
		const nativeDirects = store.piDelivery.available;
		return store.all<{ message_id: string; thread_id: string }>(
			`SELECT p.id AS message_id,p.root AS thread_id FROM posts p
			WHERE p.board_id=? AND p.author NOT IN (SELECT value FROM json_each(?)) AND NOT EXISTS
			(SELECT 1 FROM json_each(?) WHERE value=p.id) AND (EXISTS
			(SELECT 1 FROM subscriptions s WHERE s.board_id=p.board_id
			AND s.agent IN (SELECT value FROM json_each(?)) AND s.enabled=1
			AND (s.agent=? OR NOT EXISTS (SELECT 1 FROM subscriptions n WHERE n.board_id=s.board_id AND n.target=s.target AND n.agent=?))
			AND s.target=CASE WHEN p.id=p.root THEN 'channel:'||p.channel ELSE 'thread:'||p.root END)
			${
				nativeDirects
					? `OR EXISTS (SELECT 1 FROM board_pi_delivery d WHERE d.board_id=p.board_id
			AND d.post_seq=p.seq AND d.target_ref=? AND d.direct=1)`
					: ""
			})
			ORDER BY p.seq ASC LIMIT 50`,
			caller.boardId,
			identities,
			JSON.stringify(seen),
			identities,
			caller.agentName,
			caller.agentName,
			...(nativeDirects ? [caller.agentName] : []),
		);
	} finally {
		store.close();
	}
}

function requirePiRoot(caller: PiBoardBinding) {
	if (
		caller.sessionId !== caller.rootSessionId ||
		caller.agentName !== `/${caller.sessionId}`
	)
		throw new Error("Only the Pi Board owner may route external notices");
}

/** Publish the existing owner's verified directory, never a second Pi identity. */
export function reconcilePiBoardMembers(
	caller: PiBoardBinding,
	refs: readonly string[],
	aliases: [string, string][] = [],
) {
	requirePiRoot(caller);
	if (!existsSync(caller.databasePath)) return;
	const identities = new Map(
		[...new Set([caller.agentName, ...refs])].map((ref) => {
			if (!/^\/[a-zA-Z0-9_.-]+$/.test(ref) || ref === "/root")
				throw new Error("Invalid native Pi Board target");
			return [ref, new Set<string>()] as const;
		}),
	);
	for (const [alias, ref] of aliases) {
		if (alias !== ref && /^\/root(?:\/[a-zA-Z0-9_-]+)*$/.test(alias))
			identities.get(ref)?.add(alias);
	}
	const targets = [...identities].map(([ref, aliases]) => ({
		ref,
		aliases: [...aliases].sort(),
	}));
	const reader = new BoardStore(caller.databasePath, false);
	try {
		const current = reader.readPiEnrollment(
			caller.boardId,
			caller.rootSessionId,
			targets,
		);
		if (current !== false) return current;
	} finally {
		reader.close();
	}
	const writer = new BoardStore(caller.databasePath, true, [], caller.boardId);
	try {
		return writer.reconcilePiEnrollment(
			caller.boardId,
			caller.rootSessionId,
			targets,
		);
	} finally {
		writer.close();
	}
}

export function readPiExternalNotices(
	caller: PiBoardBinding,
	afterSeq: number,
) {
	requirePiRoot(caller);
	if (!Number.isSafeInteger(afterSeq) || afterSeq < 0)
		throw new Error("Invalid Pi Board delivery position");
	if (!existsSync(caller.databasePath))
		return { nextCursor: afterSeq, notices: [] };
	const store = new BoardStore(caller.databasePath, false);
	try {
		return store.hasPiBoard(caller.boardId, caller.rootSessionId)
			? store.piDelivery.poll(caller.boardId, afterSeq)
			: { nextCursor: afterSeq, notices: [] };
	} finally {
		store.close();
	}
}

/** Native-only capabilities; these bindings never come from public Board tool arguments. */
export function executePiBoard(
	caller: PiBoardBinding,
	memberNames: readonly string[],
	params: PiBoardParams,
	requestId: string,
	aliases: [string, string][] = [],
) {
	if (params.action === "status" && caller.sessionId !== caller.rootSessionId)
		throw new Error("Only the parent session can change thread status");
	const write = MUTATIONS.has(params.action);
	if (write) checkMutationBudget(caller.agentName, params);
	validateMutation(params);
	if (write) {
		const identityAliases = new Map(aliases);
		for (const value of [
			...(params.notify ?? []).filter((ref) => !SESSION_REF.test(ref)),
			...(params.agent === undefined ? [] : [params.agent]),
		]) {
			const path = agentPath(value, caller.legacyAgentName ?? caller.agentName);
			const target = identityAliases.get(path) ?? path;
			if (!memberNames.includes(target))
				throw new Error(`Agent not bound to this tree: ${target}`);
		}
	}

	const exists = existsSync(caller.databasePath);
	if (!exists && params.notify?.some((ref) => SESSION_REF.test(ref)))
		throw new Error('Use a registered agent ref from list(of="agents")');
	if (!exists && params.action !== "post") {
		if (
			params.action === "search" ||
			(params.action === "list" && params.channel === undefined)
		)
			return { value: emptyBoardResult(params), recipients: [] };
		throw new Error("This board has no channels or posts yet");
	}
	const store = new BoardStore(caller.databasePath, write, aliases);
	try {
		const scope = {
			source: "pi",
			boardId: caller.boardId,
			rootSessionId: caller.rootSessionId,
			ownerFolder: caller.ownerFolder,
			invocationNamespace: caller.sessionId,
			agentName: caller.agentName,
			...(caller.legacyAgentName
				? { legacyAgentName: caller.legacyAgentName }
				: {}),
			members: memberNames,
		} as const;
		return store.execute(scope, params, requestId);
	} finally {
		store.close();
	}
}
