import type {
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { minuteTimestamp } from "../timestamps.js";
import { isContextAgentName } from "./agent-identity.js";
import type { NoteSnapshotData } from "./bridge.js";
import { canonicalPath } from "./note-query.js";
import { type NoteRevision, NotesStore, type SessionRef } from "./store.js";

export { normalizeNoteParams, readNotes } from "./note-query.js";

export const NOTE_RECEIPT = "notes-compaction:note:v1";
export interface NoteReceipt {
	protocol: 1;
	sessionId: string;
	windowId: string;
	runId: string;
	origin?: "routed";
	/** Model-invisible recovery snapshot follows native fork and branch projections. */
	revision: NoteRevision;
}

const MAX_NOTE_BYTES = 1_000_000;

export function sessionRef(ctx: ExtensionContext): SessionRef {
	return {
		id: ctx.sessionManager.getSessionId(),
		file: ctx.sessionManager.getSessionFile(),
	};
}

export function noteReceipt(data: unknown): NoteReceipt | undefined {
	if (
		!data ||
		typeof data !== "object" ||
		!("protocol" in data) ||
		data.protocol !== 1 ||
		!("revision" in data)
	)
		return;
	const record = data as Partial<NoteReceipt>;
	const revision = record.revision;
	if (
		typeof record.sessionId !== "string" ||
		typeof record.windowId !== "string" ||
		typeof record.runId !== "string" ||
		(record.origin !== undefined && record.origin !== "routed") ||
		!revision ||
		typeof revision.id !== "string" ||
		typeof revision.path !== "string" ||
		typeof revision.text !== "string" ||
		!["replace", "append", "delete"].includes(revision.mode) ||
		!Number.isFinite(revision.createdAt) ||
		!Number.isFinite(revision.updatedAt)
	)
		return;
	return record as NoteReceipt;
}

function relativeLegacyPath(path: string): string {
	const components = path.split("/");
	const boundary = components.indexOf("notes");
	return components[0] === "" &&
		isContextAgentName(components.slice(0, boundary).join("/")) &&
		boundary > 1
		? components.slice(boundary + 1).join("/")
		: path;
}

function snapshotNotes(data: unknown, id: string): NoteRevision[] | undefined {
	if (
		!data ||
		typeof data !== "object" ||
		!("protocol" in data) ||
		data.protocol !== 1 ||
		!("files" in data) ||
		!Array.isArray(data.files)
	)
		return;
	const notes: NoteRevision[] = [];
	for (const file of data.files) {
		if (
			!file ||
			typeof file !== "object" ||
			typeof file.path !== "string" ||
			typeof file.text !== "string"
		)
			continue;
		notes.push({
			id,
			path: relativeLegacyPath(file.path),
			text: file.text,
			mode: file.operation === "local_append_overlay" ? "append" : "replace",
			createdAt: typeof file.createdAt === "number" ? file.createdAt : 0,
			updatedAt: typeof file.updatedAt === "number" ? file.updatedAt : 0,
		});
	}
	return notes;
}

/** Only selected-branch receipts choose visible revisions. Sibling writes never leak. */
export function collectNotes(
	store: Pick<NotesStore, "read">,
	entries: readonly SessionEntry[],
): Map<string, NoteRevision> {
	const notes = new Map<string, NoteRevision>();
	for (const entry of entries) {
		if (
			entry.type === "branch_summary" &&
			entry.details &&
			typeof entry.details === "object" &&
			"codexContextNoteHandoff" in entry.details
		) {
			for (const note of snapshotNotes(
				entry.details.codexContextNoteHandoff,
				entry.id,
			) ?? [])
				notes.set(note.path, note);
			continue;
		}
		if (entry.type !== "custom") continue;
		if (entry.customType === NOTE_RECEIPT) {
			const receipt = noteReceipt(entry.data);
			if (!receipt)
				throw new Error(
					"A saved note could not be read. Open an intact session branch to recover it.",
				);
			const revision = store.read(receipt.revision.id) ?? receipt.revision;
			if (revision.mode === "delete") notes.delete(revision.path);
			else notes.set(revision.path, revision);
		} else if (entry.customType === "codex-context-note") {
			const data = entry.data as
				| {
						protocol?: unknown;
						path?: unknown;
						text?: unknown;
						action?: unknown;
						timestamp?: unknown;
				  }
				| undefined;
			if (
				data?.protocol !== 1 ||
				typeof data.path !== "string" ||
				typeof data.text !== "string" ||
				(data.action !== "write" && data.action !== "append")
			)
				continue;
			const path = relativeLegacyPath(data.path);
			const previous = notes.get(path);
			const time = typeof data.timestamp === "number" ? data.timestamp : 0;
			notes.set(path, {
				id: entry.id,
				path,
				text:
					data.action === "append"
						? (previous?.text ?? "") + data.text
						: data.text,
				mode: "replace",
				createdAt: previous?.createdAt ?? time,
				updatedAt: time,
			});
		} else if (entry.customType === "codex-context-note-snapshot") {
			const snapshot = snapshotNotes(entry.data, entry.id);
			if (!snapshot) continue;
			notes.clear();
			for (const note of snapshot) notes.set(note.path, note);
		}
	}
	return notes;
}

/** Receipts carry recovery text, so detached reads need neither a database nor another process. */
export function exportNotesSnapshot(
	entries: readonly SessionEntry[],
	agentName: string,
): NoteSnapshotData {
	if (!isContextAgentName(agentName))
		throw new Error("Invalid notes agent identity");
	const notes = collectNotes({ read: () => undefined }, entries);
	const snapshot: NoteSnapshotData = {
		protocol: 1,
		timestamp: Date.now(),
		files: [...notes.values()]
			.sort((a, b) => a.path.localeCompare(b.path))
			.map((note) => ({
				path: `${agentName}/notes/${canonicalPath(note.path, agentName)}`,
				text: note.text,
				createdAt: note.createdAt,
				updatedAt: note.updatedAt,
				operation: "local_replacement" as const,
			})),
	};
	if (
		snapshot.files.some(
			(file) => Buffer.byteLength(file.text) > MAX_NOTE_BYTES,
		) ||
		Buffer.byteLength(JSON.stringify(snapshot)) > 10_000_000
	)
		throw new Error(
			"Notes snapshot exceeds the retained checkpoint size limit",
		);
	return snapshot;
}

export function noteHints(
	store: NotesStore,
	ctx: ExtensionContext,
	agent: string,
): string {
	const paths = [
		...collectNotes(store, ctx.sessionManager.getBranch()).values(),
	]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, 5)
		.map((note) => `${agent}/notes/${note.path}`);
	return paths.length
		? `Recent notes in virtual filesystem: ${paths.join(", ")}`.slice(0, 4000)
		: "";
}

export function appendNoteReceipt(
	pi: ExtensionAPI,
	store: NotesStore,
	ctx: ExtensionContext,
	root: string,
	path: string,
	text: string,
	mode: "replace" | "delete",
	createdAt: number,
	now: number,
	windowId: string,
	runId: string,
	routed = false,
): void {
	let revision: NoteRevision;
	try {
		revision = store.write(sessionRef(ctx), {
			path,
			text,
			mode,
			createdAt,
			updatedAt: now,
		});
	} catch {
		throw new Error(
			"Note not saved. Branch unchanged. Retry when local storage is available.",
		);
	}
	try {
		pi.appendEntry(NOTE_RECEIPT, {
			protocol: 1,
			sessionId: ctx.sessionManager.getSessionId(),
			windowId,
			runId,
			...(routed ? { origin: "routed" as const } : {}),
			revision,
		} satisfies NoteReceipt);
	} catch {
		throw new Error(
			`Stored ${root}${path} but did not attach it to this session. Reread before retrying.`,
		);
	}
}

export function appendNoteText(
	previous: string | undefined,
	chunk: string,
): string {
	if (!previous) return chunk;
	return !previous.endsWith("\n") && chunk && !chunk.startsWith("\n")
		? `${previous}\n${chunk}`
		: `${previous}${chunk}`;
}

export function mutateLocalNote(
	pi: ExtensionAPI,
	store: NotesStore,
	params: Record<string, unknown>,
	ctx: ExtensionContext,
	agent: string,
	windowId: string,
	runId: string,
	routed = false,
): Record<string, unknown> {
	const notes = collectNotes(store, ctx.sessionManager.getBranch());
	const action = String(params["action"] ?? "");
	const root = `${agent}/notes/`;
	const path = params["path"] as string;
	const canonical = `${root}${path}`;
	const now = Date.now();
	const previous = notes.get(path);

	if (action === "write_file" || action === "write") {
		const content = params["content"];
		if (typeof content !== "string")
			throw new Error("notes write requires content");
		const bytes = Buffer.byteLength(content, "utf8");
		if (bytes > MAX_NOTE_BYTES)
			throw new Error("Note file exceeds the 1,000,000-byte limit");
		appendNoteReceipt(
			pi,
			store,
			ctx,
			root,
			path,
			content,
			"replace",
			previous?.createdAt ?? now,
			now,
			windowId,
			runId,
			routed,
		);
		return {
			path: canonical,
			agent,
			updated_at: minuteTimestamp(now),
			bytes,
			...(!previous ? { created: true } : {}),
		};
	}

	if (action === "append_to_file" || action === "append") {
		const content = params["content"];
		if (typeof content !== "string")
			throw new Error("notes append requires content");
		const updated = appendNoteText(previous?.text, content);
		const bytes = Buffer.byteLength(updated, "utf8");
		if (bytes > MAX_NOTE_BYTES)
			throw new Error("Note file exceeds the 1,000,000-byte limit");
		appendNoteReceipt(
			pi,
			store,
			ctx,
			root,
			path,
			updated,
			"replace",
			previous?.createdAt ?? now,
			now,
			windowId,
			runId,
			routed,
		);
		return {
			path: canonical,
			agent,
			updated_at: minuteTimestamp(now),
			bytes,
			...(!previous ? { created: true } : {}),
		};
	}

	if (action === "delete_file" || action === "delete") {
		if (!previous) return { path: canonical, deleted: false };
		appendNoteReceipt(
			pi,
			store,
			ctx,
			root,
			path,
			"",
			"delete",
			previous.createdAt,
			now,
			windowId,
			runId,
			routed,
		);
		return { path: canonical, deleted: true };
	}

	throw new Error(`Unsupported notes mutation ${action}`);
}
