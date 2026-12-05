import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
	buildSessionContext,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
// An optional host projects the same durable records in inference, compaction and replay.
const BRIEFING = "codex-context-briefing";
const BRIEFING_CHANNEL = "@howaboua/pi-codex-conversion/context-briefings/v1";

interface CodexContextBriefing {
	protocol: 1;
	id: string;
	owner: string;
	key: string;
	content: string;
}

type CodexContextBriefingHandler = (
	ctx: ExtensionContext,
	windowId: string | undefined,
	messages?: readonly AgentMessage[],
) => Promise<void>;

type BriefingRequest =
	| { protocol: 1; action: "available"; available?: boolean }
	| {
			protocol: 1;
			action: "record";
			ctx: ExtensionContext;
			windowId: string | undefined;
			messages?: readonly AgentMessage[];
			pending: Promise<void>[];
	  };

export function registerContextBriefing(
	pi: ExtensionAPI,
	record: CodexContextBriefingHandler,
) {
	const unsubscribe = pi.events.on(BRIEFING_CHANNEL, (value) => {
		const request = value as BriefingRequest | undefined;
		if (request?.protocol === 1 && request.action === "record")
			request.pending.push(
				record(request.ctx, request.windowId, request.messages),
			);
	});
	pi.on("session_shutdown", unsubscribe);
	pi.on("context_with_system", async (event, ctx) => {
		const request: BriefingRequest = { protocol: 1, action: "available" };
		pi.events.emit(BRIEFING_CHANNEL, request);
		if (request.available === true) return;
		try {
			await record(ctx, undefined, event.messages);
			return { messages: projectNative(ctx, event.messages) };
		} catch (error) {
			ctx.abort();
			throw error;
		}
	});
}

export function contextBriefingWindow(
	ctx: ExtensionContext,
	windowId?: string,
) {
	const branch = ctx.sessionManager.getBranch();
	const compaction = branch.findLastIndex(
		(entry) =>
			entry.type === "compaction" &&
			!(
				entry.details &&
				typeof entry.details === "object" &&
				"strategy" in entry.details &&
				entry.details.strategy === "codex-context-window"
			),
	);
	const boundary = branch.findLastIndex((entry) => briefingIdentity(entry));
	return compaction > boundary
		? branch[compaction]!.id
		: (windowId ??
				(boundary >= 0
					? briefingIdentity(branch[boundary]!)?.currentWindowId
					: undefined) ??
				ctx.sessionManager.getSessionId());
}

export function hasContextRollover(ctx: ExtensionContext): boolean {
	return ctx.sessionManager.getBranch().some((entry) => {
		if (entry.type === "compaction") return true;
		return (briefingIdentity(entry)?.windowNumber ?? 0) > 0;
	});
}

/** Consume owner-authored identities without depending on an optional runtime. */
function briefingIdentity(entry: SessionEntry) {
	if (entry.type !== "custom_message") return;
	const details = entry.details;
	if (!details || typeof details !== "object") return;
	let identity: unknown;
	if (
		entry.customType === "notes-compaction:window:v1" &&
		"protocol" in details &&
		details.protocol === 1 &&
		"kind" in details &&
		details.kind === "window" &&
		"identity" in details
	)
		identity = details.identity;
	else if (
		entry.customType === "codex-context-window" &&
		"contextManagement" in details &&
		details.contextManagement &&
		typeof details.contextManagement === "object" &&
		"kind" in details.contextManagement &&
		details.contextManagement.kind === "window"
	)
		identity = details.contextManagement;
	if (
		identity &&
		typeof identity === "object" &&
		"currentWindowId" in identity &&
		typeof identity.currentWindowId === "string" &&
		identity.currentWindowId &&
		"windowNumber" in identity &&
		typeof identity.windowNumber === "number" &&
		Number.isInteger(identity.windowNumber) &&
		identity.windowNumber >= 0
	)
		return {
			currentWindowId: identity.currentWindowId,
			windowNumber: identity.windowNumber,
		};
}

export async function recordContextBriefing(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	owner: string,
	key: string,
	content: () => Promise<string | undefined>,
) {
	const saved = ctx.sessionManager
		.getEntries()
		.findLast(
			(entry) =>
				entry.type === "custom" &&
				entry.customType === BRIEFING &&
				readBriefing(entry.data).owner === owner &&
				readBriefing(entry.data).key === key,
		);
	if (saved?.type === "custom") {
		// Tree may select an ancestor before its metadata child. Reuse immutable bytes/ID.
		if (
			!ctx.sessionManager
				.getBranch()
				.some(
					(entry) =>
						entry.type === "custom" &&
						entry.customType === BRIEFING &&
						readBriefing(entry.data).owner === owner &&
						readBriefing(entry.data).key === key,
				)
		)
			pi.appendEntry(BRIEFING, readBriefing(saved.data));
		return;
	}
	const value = await content();
	if (value === undefined) return;
	pi.appendEntry(BRIEFING, {
		protocol: 1,
		id: randomUUID(),
		owner,
		key,
		content: value,
	} satisfies CodexContextBriefing);
}

function projectNative(
	ctx: ExtensionContext,
	messages: NativeMessage[],
): NativeMessage[] {
	const entries = ctx.sessionManager.getBranch().map((entry) => {
		if (entry.type !== "custom" || entry.customType !== BRIEFING) return entry;
		const briefing = readBriefing(entry.data);
		return {
			...entry,
			type: "custom_message" as const,
			content: briefing.content,
			display: false,
			details: briefing,
		};
	});
	const reconstructed = buildSessionContext(entries).messages;
	const positions = new Map<string, number[]>();
	messages.forEach((message, index) => {
		const key = messageKey(message);
		const indices = positions.get(key) ?? [];
		indices.push(index);
		positions.set(key, indices);
	});
	const insertions = new Map<number, NativeMessage[]>();
	let pending: NativeMessage[] = [];
	let last = messages[0]?.role === "system" ? 0 : -1;
	const insert = (index: number) => {
		if (!pending.length) return;
		const position =
			messages[0]?.role === "system" ? Math.max(1, index) : index;
		insertions.set(position, [...(insertions.get(position) ?? []), ...pending]);
		pending = [];
	};
	for (const message of reconstructed) {
		const index = positions.get(messageKey(message))?.shift();
		if (index !== undefined) {
			insert(index);
			last = index;
		} else if (message.role === "custom" && message.customType === BRIEFING) {
			pending.push(message);
		}
	}
	insert(last + 1);
	return messages
		.flatMap((message, index) => [...(insertions.get(index) ?? []), message])
		.concat(insertions.get(messages.length) ?? []);
}

type NativeMessage = ReturnType<typeof buildSessionContext>["messages"][number];
function messageKey(message: NativeMessage) {
	return JSON.stringify([
		message.role,
		message.timestamp,
		message.role === "custom"
			? message.customType === BRIEFING
				? readBriefing(message.details).id
				: message.customType
			: message.role === "toolResult"
				? message.toolCallId
				: undefined,
	]);
}
function readBriefing(value: unknown): CodexContextBriefing {
	if (
		!value ||
		typeof value !== "object" ||
		!("protocol" in value) ||
		value.protocol !== 1 ||
		!("id" in value) ||
		typeof value.id !== "string" ||
		!("owner" in value) ||
		typeof value.owner !== "string" ||
		!("key" in value) ||
		typeof value.key !== "string" ||
		!("content" in value) ||
		typeof value.content !== "string"
	)
		throw new Error("Invalid saved context briefing");
	return value as CodexContextBriefing;
}
