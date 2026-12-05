import type { ToolCall, ToolResultMessage } from "@earendil-works/pi-ai";
import {
	buildSessionProjection,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { NOTE_RECEIPT, type NoteReceipt, noteReceipt } from "./notes.js";
import { isNoteSave } from "./query-input.js";

export const NESTED_NOTE_OUTCOME = "notes-compaction:nested-write:v1";
export type NestedNoteOutcome = {
	protocol: 1;
	runId: string;
	windowId: string;
	callId: string;
	parentCallId: string;
	origin?: "routed";
} & ({ pending: true; saved: false } | { pending: false; saved: boolean });
export const NOTES_RUN_ENTRY = "notes-compaction:run:v1";

/** A receipt proves persistence. Current-run tool outcomes prove the checkpoint actually completed. */
export function hasFreshNotes(
	branch: readonly SessionEntry[],
	windowId: string | undefined,
	runId?: string,
): boolean {
	const { messages, receipts, outcomes } = noteEvidence(
		branch,
		windowId,
		runId,
	);
	const final = messages.findLast((message) => message.role === "assistant");
	if (
		final?.role !== "assistant" ||
		final.stopReason !== "stop" ||
		final.content.some((block) => block.type === "toolCall")
	)
		return false;
	return completedWrites(
		messages.flatMap((message) =>
			message.role === "assistant"
				? message.content.filter((block) => block.type === "toolCall")
				: [],
		),
		messages.flatMap((message) =>
			message.role === "toolResult" ? [message] : [],
		),
		receipts,
		outcomes,
		messages.flatMap((message) =>
			message.role === "toolResult" ? [message] : [],
		),
	);
}

/** Only the preceding tool-call group (or completed same-group predecessors) qualifies. */
export function hasPrecedingNoteWrite(
	branch: readonly SessionEntry[],
	windowId: string | undefined,
	runId: string,
	requestCallId: string,
	parentCallId?: string,
): boolean {
	const { messages, receipts, outcomes } = noteEvidence(
		branch,
		windowId,
		runId,
	);
	if (parentCallId) {
		// The running cell has no result yet. Only Notes-owned completed write
		// outcomes under its exec/wait scopes can prove a same-cell save.
		const issuingCall = messages.findLastIndex(
			(message) =>
				message.role === "assistant" &&
				message.content.some(
					(block) => block.type === "toolCall" && block.id === parentCallId,
				),
		);
		if (issuingCall < 0) return false;
		const parents = new Set([parentCallId]);
		const initial = messages.find(
			(message) =>
				message.role === "toolResult" && message.toolCallId === parentCallId,
		);
		const cell = initial?.role === "toolResult" ? codeCell(initial) : undefined;
		if (cell) {
			for (const message of messages.slice(issuingCall)) {
				if (message.role !== "assistant") continue;
				for (const call of message.content) {
					if (
						call.type === "toolCall" &&
						call.name === "wait" &&
						call.arguments["cell_id"] === cell.id
					)
						parents.add(call.id);
				}
			}
		}
		const local = outcomes.filter(
			(item) => parents.has(item.parentCallId) && item.origin !== "routed",
		);
		if (local.length)
			return (
				receipts.length > 0 &&
				local.every((item) => !item.pending && item.saved)
			);
	}
	const issuingCallId = parentCallId ?? requestCallId;
	const request = messages.findLastIndex(
		(message) =>
			message.role === "assistant" &&
			message.content.some(
				(block) => block.type === "toolCall" && block.id === issuingCallId,
			),
	);
	if (request < 0) return false;
	const groups = messages
		.slice(0, request + 1)
		.flatMap((message) =>
			message.role === "assistant"
				? [message.content.filter((block) => block.type === "toolCall")]
				: [],
		)
		.filter((calls) => calls.length > 0);
	const current = groups.pop() ?? [];
	const predecessors = current.slice(
		0,
		current.findIndex((call) => call.id === issuingCallId),
	);
	const calls = predecessors.length ? predecessors : (groups.at(-1) ?? []);
	const allResults = messages.flatMap((message) =>
		message.role === "toolResult" ? [message] : [],
	);
	const results = allResults.filter((result) =>
		calls.some(
			(call) => call.id === result.toolCallId && call.name === result.toolName,
		),
	);
	return (
		calls.length > 0 &&
		calls.every((call) =>
			results.some((result) => result.toolCallId === call.id),
		) &&
		completedWrites(calls, results, receipts, outcomes, allResults)
	);
}

function noteEvidence(
	branch: readonly SessionEntry[],
	windowId: string | undefined,
	runId?: string,
) {
	const lastUser = branch.findLastIndex(
		(entry) => entry.type === "message" && entry.message.role === "user",
	);
	const lastMessage = branch.findLastIndex(
		(entry) =>
			entry.type === "custom_message" ||
			(entry.type === "message" && entry.message.role !== "system"),
	);
	// Custom kickoffs have no user message. Scope both receipts and tool outcomes
	// to their native preparation boundary, not an earlier custom-only run.
	// /tree returns to a prompt's parent, which can include its preparation marker
	// without the prompt. Only a delivered message starts a new historical run.
	const runStart = branch.findLastIndex(
		(entry, index) =>
			entry.type === "custom" &&
			entry.customType === NOTES_RUN_ENTRY &&
			entry.data &&
			typeof entry.data === "object" &&
			"runId" in entry.data &&
			(runId ? entry.data.runId === runId : index < lastMessage),
	);
	const run = branch.slice(Math.max(lastUser, runStart) + 1);
	const receipts = run
		.filter(
			(entry) => entry.type === "custom" && entry.customType === NOTE_RECEIPT,
		)
		.flatMap((entry) =>
			entry.type === "custom" ? [noteReceipt(entry.data)] : [],
		)
		.filter((receipt): receipt is NoteReceipt =>
			Boolean(
				receipt &&
				receipt.origin !== "routed" &&
				receipt.revision.mode !== "delete" &&
				receipt.windowId === windowId &&
				(!runId || receipt.runId === runId),
			),
		);
	const messages = buildSessionProjection(run).messages;
	return { messages, receipts, outcomes: noteOutcomes(run, windowId, runId) };
}

function noteOutcomes(
	run: readonly SessionEntry[],
	windowId: string | undefined,
	runId?: string,
) {
	const outcomes = run.flatMap((entry) => {
		if (entry.type !== "custom" || entry.customType !== NESTED_NOTE_OUTCOME)
			return [];
		const value = entry.data as Partial<NestedNoteOutcome> | undefined;
		return value?.protocol === 1 &&
			value.windowId === windowId &&
			(!runId || value.runId === runId) &&
			typeof value.callId === "string" &&
			typeof value.parentCallId === "string" &&
			(value.origin === undefined || value.origin === "routed") &&
			typeof value.pending === "boolean" &&
			(!value.pending || value.saved === false) &&
			typeof value.saved === "boolean"
			? [value as NestedNoteOutcome]
			: [];
	});
	// Starts remain failed proof until their matching completion replaces them.
	const latest = new Map<string, NestedNoteOutcome>();
	for (const outcome of outcomes) latest.set(outcome.callId, outcome);
	return [...latest.values()];
}

/** Identify the latest successfully saved tool group, without projecting session history. */
export function lastSavedGroup(
	run: readonly SessionEntry[],
	windowId: string,
	runId: string,
): SessionEntry | undefined {
	const allResults = run.flatMap((entry) =>
		entry.type === "message" && entry.message.role === "toolResult"
			? [entry.message]
			: [],
	);
	const outcomes = noteOutcomes(run, windowId, runId);
	let receipts: NoteReceipt[] = [];
	let results: ToolResultMessage[] = [];
	for (let i = run.length - 1; i >= 0; i--) {
		const entry = run[i]!;
		if (entry.type === "custom" && entry.customType === NOTE_RECEIPT) {
			const receipt = noteReceipt(entry.data);
			if (
				receipt &&
				receipt.origin !== "routed" &&
				receipt.revision.mode !== "delete" &&
				receipt.windowId === windowId &&
				receipt.runId === runId
			)
				receipts.push(receipt);
		}
		if (entry.type !== "message") continue;
		if (entry.message.role === "toolResult") {
			results.push(entry.message);
			continue;
		}
		if (entry.message.role !== "assistant") continue;
		const calls = entry.message.content.filter(
			(part) => part.type === "toolCall",
		);
		if (completedWrites(calls, results, receipts, outcomes, allResults))
			return entry;
		receipts = [];
		results = [];
	}
}

function completedWrites(
	calls: readonly ToolCall[],
	results: readonly ToolResultMessage[],
	receipts: readonly NoteReceipt[],
	outcomes: readonly NestedNoteOutcome[],
	allResults: readonly ToolResultMessage[],
): boolean {
	if (!receipts.length) return false;
	const writes = calls.filter(
		(call) => call.name === "notes" && isNoteSave(call.arguments),
	);
	let completedWrite = false;
	for (const call of writes) {
		const result = results.find(
			(result) =>
				result.toolCallId === call.id && result.toolName === call.name,
		);
		if (
			result?.details &&
			typeof result.details === "object" &&
			"notesCompactionRouted" in result.details &&
			result.details["notesCompactionRouted"] === true
		)
			continue;
		if (
			!result ||
			result.isError ||
			!result.details ||
			typeof result.details !== "object" ||
			!("notesCompaction" in result.details)
		)
			return false;
		const details = result.details["notesCompaction"];
		if (
			!details ||
			typeof details !== "object" ||
			!("protocol" in details) ||
			details["protocol"] !== 1 ||
			!("saved" in details) ||
			details["saved"] !== true ||
			!("runId" in details) ||
			!receipts.some((receipt) => receipt?.runId === details["runId"])
		)
			return false;
		completedWrite = true;
	}
	for (const result of results) {
		const cell = codeCell(result);
		const terminal = cell
			? allResults.findLast(
					(item) =>
						codeCell(item)?.id === cell.id &&
						codeCell(item)?.status !== "yielded",
				)
			: undefined;
		const parents = new Set(
			allResults
				.filter((item) => cell && codeCell(item)?.id === cell.id)
				.map((item) => item.toolCallId),
		);
		parents.add(result.toolCallId);
		const completed = outcomes.filter((item) => parents.has(item.parentCallId));
		const local = completed.filter((item) => item.origin !== "routed");
		if (local.length) {
			if (local.some((item) => !item.saved)) return false;
			if (
				result.isError ||
				(cell &&
					(!terminal ||
						terminal.isError ||
						codeCell(terminal)?.status !== "result" ||
						codeCell(terminal)?.failed))
			)
				return false;
			completedWrite = true;
		}
		// Older saved PCC runs used a note-specific completion field. Read it,
		// but new executions rely on Notes-owned outcomes and public Pi events.
		const legacy =
			result.details &&
			typeof result.details === "object" &&
			"contextNotesSaved" in result.details
				? result.details["contextNotesSaved"]
				: undefined;
		if (!completed.length && legacy !== undefined) {
			if (
				legacy === false ||
				result.isError ||
				(cell &&
					(!terminal ||
						codeCell(terminal)?.status !== "result" ||
						codeCell(terminal)?.failed))
			)
				return false;
			if (legacy === true) completedWrite = true;
		}
		const nested = result.nestedCalls;
		const noteCalls =
			nested?.calls.filter((call) => call.name === "notes") ?? [];
		const uncovered =
			legacy === true && !completed.length
				? []
				: noteCalls.filter(
						(call) => !outcomes.some((item) => item.callId === call.id),
					);
		const untrackedWrites = uncovered.filter(
			(call) => !call.arguments || isNoteSave(call.arguments),
		);
		// Pi also marks argument omission as incomplete. Notes' start/end ledger
		// proves write completion even when that bounded record loses arguments or calls.
		const tracked =
			completed.length > 0 && completed.every((item) => item.pending === false);
		if (
			untrackedWrites.some((call) => call.status !== "ok") ||
			(nested?.complete === false &&
				(noteCalls.length > 0 || completed.length > 0) &&
				!(legacy === true && !completed.length) &&
				(!tracked || untrackedWrites.length > 0))
		)
			return false;
		const nestedWrites = untrackedWrites.filter((call) =>
			isNoteSave(call.arguments),
		);
		if (
			nestedWrites.some((call) => call.status !== "ok") ||
			(nestedWrites.length && (result.isError || !nested?.complete))
		)
			return false;
		if (nestedWrites.length) completedWrite = true;
	}
	return completedWrite;
}

function codeCell(
	result: ToolResultMessage,
): { id: string; status: unknown; failed: boolean } | undefined {
	const details = result.details;
	if (
		!details ||
		typeof details !== "object" ||
		!("codeMode" in details) ||
		details["codeMode"] !== true ||
		!("cellId" in details) ||
		typeof details["cellId"] !== "string" ||
		!("status" in details)
	)
		return;
	return {
		id: details["cellId"],
		status: details["status"],
		failed: "scriptError" in details && Boolean(details["scriptError"]),
	};
}
