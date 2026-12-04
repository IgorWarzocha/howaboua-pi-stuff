import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { decodeCursor, encodeCursor } from "@howaboua/agent-comms-core/paging";
import type { NotesLifecycle } from "./lifecycle.js";
import { normalizeNoteParams, readNotes } from "./note-query.js";
import { appendNoteReceipt, collectNotes, planNoteMutation } from "./notes.js";
import { executeServerNotes } from "./server-client.js";
import type { NotesStore } from "./store.js";

const ARCHIVE_START = encodeCursor({ archive: true });

// Page through branch-owned notes, then the shared archive excluding this owner.
// A server search cannot filter our branch: its index only sees the published copy.
export async function browseServerNotes(
	ctx: ExtensionContext,
	store: NotesStore,
	agent: string,
	request: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	const rawCursor = request["cursor"];
	const cursor = typeof rawCursor === "string" ? rawCursor : undefined;
	if (cursor === undefined || "i" in (decodeCursor(cursor) ?? {})) {
		const branch = readNotes(
			collectNotes(store, ctx.sessionManager.getBranch()),
			request,
			agent,
		);
		if (Array.isArray(branch["results"]) && branch["results"].length)
			return {
				...branch,
				has_more: true,
				next_cursor: branch["next_cursor"] ?? ARCHIVE_START,
			};
	}

	const archived = await executeServerNotes(
		ctx,
		agent,
		cursor === ARCHIVE_START ? { ...request, cursor: undefined } : request,
		signal,
	);
	if (Array.isArray(archived["results"]))
		archived["results"] = archived["results"].filter(
			(item: unknown) =>
				!item ||
				typeof item !== "object" ||
				!("agent" in item) ||
				item.agent !== agent,
		);
	return archived;
}

// Native Notes is sequential; routed calls can also publish into the same owner.
const publishing = new WeakMap<NotesStore, Promise<unknown>>();

export async function publishServerNote(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	store: NotesStore,
	lifecycle: NotesLifecycle,
	agent: string,
	request: Record<string, unknown>,
	signal: AbortSignal | undefined,
	routed: boolean,
): Promise<Record<string, unknown>> {
	const manager = ctx.sessionManager;
	const sessionId = manager.getSessionId();
	const leaf = manager.getLeafId();
	const stillOnBranch = (base: string | null) =>
		manager.getSessionId() === sessionId &&
		(base === null ||
			manager.getLeafId() === base ||
			manager.getBranch().some((entry) => entry.id === base));
	const windowId = lifecycle.windows.current?.currentWindowId ?? "";
	const runId = lifecycle.runId;
	const pending = publishing.get(store);
	const operation = (async () => {
		await pending?.catch(() => {});
		signal?.throwIfAborted();
		if (!stillOnBranch(leaf))
			throw new Error(
				"Note not published. Select the intended branch and retry.",
			);
		const publishLeaf = manager.getLeafId();
		const { result, revision } = planNoteMutation(
			collectNotes(store, manager.getBranch()),
			normalizeNoteParams(request, agent),
			agent,
		);
		if (!revision) return result;

		// Publish exactly the selected branch's revision, not an append to the
		// archive's latest write (which may have come from a sibling branch).
		await executeServerNotes(
			ctx,
			agent,
			revision.mode === "delete"
				? request
				: { ...request, action: "write", content: revision.text },
			signal,
		);
		if (!stillOnBranch(publishLeaf))
			throw new Error(
				"Published note to the server, but the selected branch changed before it could be saved locally.",
			);
		try {
			appendNoteReceipt(
				pi,
				store,
				ctx,
				`${agent}/notes/`,
				revision,
				windowId,
				runId,
				routed,
			);
		} catch (error) {
			throw new Error(
				"Published note to the server but could not save it on this branch. Reread before retrying.",
				{ cause: error },
			);
		}
		return result;
	})();
	publishing.set(store, operation);
	try {
		return await operation;
	} finally {
		if (publishing.get(store) === operation) publishing.delete(store);
	}
}
