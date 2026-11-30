import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
	isCodexDeveloperMessageDetails,
	type CodexDeveloperMessageDetails,
} from "@howaboua/pi-codex-wire/developer-delivery";
import { formatUtcMinute } from "../time-format.ts";

// These entry names and data are stored by the toolkit; replay needs no toolkit runtime.
export const CODEX_CURRENT_TIME_REMINDER_TYPE = "codex-current-time-reminder";

interface CurrentTimeReminder extends CodexDeveloperMessageDetails {
	time: number;
}

function readReminder(value: unknown): CurrentTimeReminder {
	if (
		!isCodexDeveloperMessageDetails(value) ||
		!("time" in value) ||
		typeof value.time !== "number" ||
		!Number.isFinite(value.time) ||
		Number.isNaN(new Date(value.time).getTime())
	)
		throw new Error("Malformed persisted current time reminder");
	return value as CurrentTimeReminder;
}

export function projectCurrentTimeReminder(entry: SessionEntry): SessionEntry {
	if (
		entry.type !== "custom" ||
		entry.customType !== CODEX_CURRENT_TIME_REMINDER_TYPE
	)
		return entry;
	const reminder = readReminder(entry.data);
	const utc = formatUtcMinute(new Date(reminder.time));
	return {
		...entry,
		type: "custom_message",
		display: false,
		details: reminder,
		content: `<current_time_reminder>\n${utc}\n</current_time_reminder>`,
	};
}

export const BINDING_STATUS_TYPES = {
	ts: "codex-notebook-status",
	vm: "vm-binding-status",
} as const;

export function isBindingStatusType(customType: string): boolean {
	return (
		customType === BINDING_STATUS_TYPES.ts ||
		customType === BINDING_STATUS_TYPES.vm
	);
}

interface BindingStatus extends CodexDeveloperMessageDetails {
	content: string;
	title: string;
}

export function readBindingStatus(value: unknown): BindingStatus {
	if (
		!isCodexDeveloperMessageDetails(value) ||
		!("content" in value) ||
		typeof value.content !== "string" ||
		!value.content.trim() ||
		!("title" in value) ||
		typeof value.title !== "string" ||
		!value.title.trim()
	)
		throw new Error("Malformed persisted binding status");
	return { ...value, content: value.content, title: value.title };
}

export function projectBindingStatusEntry(entry: SessionEntry): SessionEntry {
	if (entry.type !== "custom" || !isBindingStatusType(entry.customType))
		return entry;
	const status = readBindingStatus(entry.data);
	return {
		...entry,
		type: "custom_message",
		content: status.content,
		display: false,
		details: status,
	};
}

export const CODEX_TOOLKIT_UPDATE_TYPE = "codex-toolkit-update";

interface ToolkitTool {
	name: string;
	description: string;
	contract: string;
	namespace: string;
}

interface ToolkitUpdate extends CodexDeveloperMessageDetails {
	rootId: string;
	compactionId: string | null;
	content: string;
	tools: ToolkitTool[];
	unlisted?: string[];
	namespaces: Record<string, string>;
}

export function readToolkitUpdate(value: unknown): ToolkitUpdate {
	if (
		!isCodexDeveloperMessageDetails(value) ||
		!("rootId" in value) ||
		typeof value.rootId !== "string" ||
		!("compactionId" in value) ||
		(value.compactionId !== null && typeof value.compactionId !== "string") ||
		!("content" in value) ||
		typeof value.content !== "string" ||
		!("tools" in value) ||
		!Array.isArray(value.tools) ||
		!value.tools.every(
			(tool: unknown) =>
				tool &&
				typeof tool === "object" &&
				["name", "description", "contract", "namespace"].every(
					(key) => typeof (tool as Record<string, unknown>)[key] === "string",
				),
		) ||
		("unlisted" in value &&
			(!Array.isArray(value.unlisted) ||
				!value.unlisted.every((name: unknown) => typeof name === "string"))) ||
		!("namespaces" in value) ||
		!value.namespaces ||
		typeof value.namespaces !== "object" ||
		Array.isArray(value.namespaces) ||
		!Object.values(value.namespaces).every(
			(description) => typeof description === "string",
		)
	)
		throw new Error("Malformed persisted toolkit update");
	return value as ToolkitUpdate;
}

export function projectToolkitUpdate(entry: SessionEntry): SessionEntry {
	if (entry.type !== "custom" || entry.customType !== CODEX_TOOLKIT_UPDATE_TYPE)
		return entry;
	const update = readToolkitUpdate(entry.data);
	return {
		...entry,
		type: "custom_message",
		content: update.content,
		display: false,
		details: update,
	};
}

export const CODEX_CONTEXT_BRIEFING_TYPE = "codex-context-briefing";
/** Persist with pi.appendEntry(CODEX_CONTEXT_BRIEFING_TYPE, briefing). IDs and content are immutable. */
export interface CodexContextBriefing {
	protocol: 1;
	id: string;
	owner: string;
	key: string;
	content: string;
}

export function readCodexContextBriefing(value: unknown): CodexContextBriefing {
	if (
		!value ||
		typeof value !== "object" ||
		!("protocol" in value) ||
		value.protocol !== 1 ||
		!("id" in value) ||
		typeof value.id !== "string" ||
		!value.id ||
		!("owner" in value) ||
		typeof value.owner !== "string" ||
		!value.owner ||
		!("key" in value) ||
		typeof value.key !== "string" ||
		!value.key ||
		!("content" in value) ||
		typeof value.content !== "string" ||
		!value.content.trim()
	)
		throw new Error("Malformed persisted context briefing");
	return value as CodexContextBriefing;
}

export function projectCodexContextBriefing(entry: SessionEntry): SessionEntry {
	if (
		entry.type !== "custom" ||
		entry.customType !== CODEX_CONTEXT_BRIEFING_TYPE
	)
		return entry;
	const briefing = readCodexContextBriefing(entry.data);
	return {
		...entry,
		type: "custom_message",
		content: briefing.content,
		display: false,
		details: briefing,
	};
}
