import type {
	AgentToolResult,
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { parseCanonicalNotePath } from "@howaboua/agent-comms-core/notes-store";
import { contextAgentIdentity, contextAgentNames } from "./agent-identity.js";
import { useHistory } from "./history.js";
import type { HistorySearch } from "./history-search.js";
import type { NotesLifecycle } from "./lifecycle.js";
import { noteResult } from "./note-result.js";
import { canonicalPath, normalizeNoteParams, readNotes } from "./note-query.js";
import { appendNoteReceipt, collectNotes, mutateLocalNote } from "./notes.js";
import { executeServerNotes } from "./server-client.js";
import {
	readSharedHistory,
	readSharedNotes,
	sharedNotesUnavailable,
} from "./shared-notes.js";
import type { NotesStore } from "./store.js";
import {
	prepareHistoryArguments,
	prepareNotesArguments,
	queryArguments,
	queryHelp,
	result,
} from "./tool-contracts.js";

const WRITE_ACTIONS = new Set(["write", "append", "delete"]);

export function createQueryExecutor(
	pi: ExtensionAPI,
	store: NotesStore,
	lifecycle: NotesLifecycle,
	search: HistorySearch,
	shared = false,
) {
	const assertActive = () => {
		if (!lifecycle.active && !shared)
			throw new Error("Notes inactive. Ask the user to check /notes.");
	};

	async function notes(
		callId: string,
		input: unknown,
		signal: AbortSignal | undefined,
		ctx: ExtensionContext,
	): Promise<AgentToolResult<unknown>> {
		const prepared = prepareNotesArguments(input);
		const help = queryHelp("notes", prepared);
		if (help) return help;
		assertActive();
		const raw = queryArguments("notes", prepared);
		if (!shared) {
			let unavailable: unknown;
			try {
				const saved = await readSharedNotes(
					ctx,
					store,
					raw,
					signal,
					lifecycle.bridge?.loadSavedSession,
				);
				if (saved) return noteResult(saved);
			} catch (error) {
				signal?.throwIfAborted();
				if (!sharedNotesUnavailable(error)) throw error;
				unavailable = error;
			}
			try {
				const routed = await lifecycle.bridge?.route?.(
					{ namespace: "notes", params: raw },
					callId,
					ctx,
					signal,
				);
				if (routed)
					return {
						...routed,
						...noteResult(routed.structuredContent),
						details: routed.details,
					};
			} catch (error) {
				signal?.throwIfAborted();
				if (!unavailable || !sharedNotesUnavailable(error)) throw error;
				throw unavailable;
			}
			if (unavailable) throw unavailable;
		}

		const identity = contextAgentIdentity(ctx);
		const localRaw = { ...raw };
		for (const key of ["path", "prefix", "path_prefix", "agent"]) {
			const value = localRaw[key];
			if (typeof value !== "string") continue;
			const alias = contextAgentNames(identity).find(
				(name) =>
					value === name ||
					value === `${name}/notes` ||
					value.startsWith(`${name}/notes/`),
			);
			if (alias)
				localRaw[key] = `${identity.agentName}${value.slice(alias.length)}`;
		}
		const agent = lifecycle.agent(ctx);
		if (signal?.aborted) throw new Error("Note operation cancelled");

		if (lifecycle.storage === "server" && !shared) {
			const serverRequest: Record<string, unknown> = { ...prepared };
			if (typeof serverRequest["agent"] === "string") {
				const alias = contextAgentNames(identity).find(
					(name) => serverRequest["agent"] === name,
				);
				if (alias) serverRequest["agent"] = agent;
			}
			const serverResponse = await executeServerNotes(
				ctx,
				agent,
				serverRequest,
				signal,
			);
			const publicAction = String(serverRequest["action"] ?? "");
			if (!WRITE_ACTIONS.has(publicAction)) return noteResult(serverResponse);
			const parsed =
				typeof serverResponse["path"] === "string"
					? parseCanonicalNotePath(serverResponse["path"])
					: undefined;
			const relPath =
				parsed?.relPath ?? canonicalPath(serverRequest["path"], agent);
			const content =
				typeof serverRequest["content"] === "string"
					? serverRequest["content"]
					: "";
			appendNoteReceipt(
				pi,
				store,
				ctx,
				`${agent}/notes/`,
				relPath,
				content,
				publicAction === "delete" ? "delete" : "replace",
				Date.now(),
				Date.now(),
				lifecycle.windows.current?.currentWindowId ?? "",
				lifecycle.runId,
			);
			return {
				...noteResult(serverResponse),
				details: {
					notesCompaction: {
						protocol: 1,
						saved: true,
						runId: lifecycle.runId,
					},
				},
			};
		}

		const params = normalizeNoteParams(localRaw, agent);
		const action = String(params["action"] ?? "");
		if (
			action === "write_file" ||
			action === "write" ||
			action === "append_to_file" ||
			action === "append" ||
			action === "delete_file" ||
			action === "delete"
		) {
			return {
				...noteResult(
					mutateLocalNote(
						pi,
						store,
						params,
						ctx,
						agent,
						lifecycle.windows.current?.currentWindowId ?? "",
						lifecycle.runId,
						shared,
					),
				),
				details: {
					...(shared
						? { codexHistoryNotes: {}, notesCompactionRouted: true }
						: {
								notesCompaction: {
									protocol: 1,
									saved: true,
									runId: lifecycle.runId,
								},
							}),
				},
			};
		}
		const savedNotes = collectNotes(store, ctx.sessionManager.getBranch());
		return noteResult(readNotes(savedNotes, params, agent));
	}

	async function history(
		callId: string,
		input: unknown,
		signal: AbortSignal | undefined,
		ctx: ExtensionContext,
	): Promise<AgentToolResult<unknown>> {
		input = prepareHistoryArguments(input);
		const help = queryHelp("history", input);
		if (help) return help;
		assertActive();
		const params = queryArguments("history", input);
		if (!shared) {
			try {
				const routed = await lifecycle.bridge?.route?.(
					{ namespace: "history", params },
					callId,
					ctx,
					signal,
				);
				if (routed) return routed;
			} catch (error) {
				signal?.throwIfAborted();
				if (
					!sharedNotesUnavailable(error) &&
					!(
						error instanceof Error &&
						error.message ===
							"Counterpart history requires its live attached owner; native history is unchanged"
					)
				)
					throw error;
				const saved = await readSharedHistory(
					ctx,
					store,
					search,
					params,
					signal,
					lifecycle.bridge?.loadSavedSession,
				);
				if (saved) return result(saved);
				throw error;
			}
			const saved = await readSharedHistory(
				ctx,
				store,
				search,
				params,
				signal,
				lifecycle.bridge?.loadSavedSession,
			);
			if (saved) return result(saved);
		}
		if (
			params["agent_name"] &&
			!contextAgentNames(contextAgentIdentity(ctx)).includes(
				String(params["agent_name"]),
			)
		)
			throw new Error(
				"Agent history unavailable. Omit agent for local history or request an accessible handoff.",
			);
		signal?.throwIfAborted();
		return result(
			await useHistory(
				ctx.sessionManager.getBranch(),
				params,
				ctx.sessionManager.getSessionId(),
				search,
				ctx.sessionManager.getEntries(),
				signal,
				shared,
			),
		);
	}

	return { notes, history };
}
