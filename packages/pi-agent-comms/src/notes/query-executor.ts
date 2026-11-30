import type {
	AgentToolResult,
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { parseCanonicalNotePath } from "@howaboua/agent-comms-core/notes-store";
import {
	contextAgentIdentity,
	contextAgentNames,
	contextTargetAgent,
} from "./agent-identity.js";
import { useHistory } from "./history.js";
import type { HistorySearch } from "./history-search.js";
import type { NotesLifecycle } from "./lifecycle.js";
import { noteResult } from "./note-result.js";
import { canonicalPath, normalizeNoteParams, readNotes } from "./note-query.js";
import {
	appendNoteReceipt,
	appendNoteText,
	collectNotes,
	mutateLocalNote,
} from "./notes.js";
import { executeServerNotes, readFullServerNote } from "./server-client.js";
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

	async function tryLocalSharedNotes(
		callId: string,
		raw: Record<string, unknown>,
		signal: AbortSignal | undefined,
		ctx: ExtensionContext,
		fallbackOnUnavailable: boolean,
	): Promise<AgentToolResult<unknown> | undefined> {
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
			if (!sharedNotesUnavailable(error)) throw error;
			if (!fallbackOnUnavailable) throw unavailable ?? error;
			return undefined;
		}
		if (unavailable) {
			if (!fallbackOnUnavailable) throw unavailable;
			return undefined;
		}
		return undefined;
	}

	async function executeServerMode(
		callId: string,
		prepared: Record<string, unknown>,
		raw: Record<string, unknown>,
		identity: ReturnType<typeof contextAgentIdentity>,
		agent: string,
		signal: AbortSignal | undefined,
		ctx: ExtensionContext,
	): Promise<AgentToolResult<unknown>> {
		const serverRequest: Record<string, unknown> = { ...prepared };
		const aliases = contextAgentNames(identity);
		for (const key of ["path", "agent"] as const) {
			const value = serverRequest[key];
			if (typeof value !== "string") continue;
			const alias = aliases.find(
				(name) =>
					value === name ||
					value === `${name}/notes` ||
					value.startsWith(`${name}/notes/`),
			);
			if (alias) serverRequest[key] = `${agent}${value.slice(alias.length)}`;
		}
		const publicAction = String(serverRequest["action"] ?? "");
		if (
			shared &&
			(publicAction === "list" || publicAction === "search") &&
			serverRequest["agent"] === undefined
		) {
			serverRequest["agent"] = agent;
		}
		const target = contextTargetAgent("notes", raw, identity.agentName);
		const isOtherAgent = !aliases.includes(target);

		if (!shared && isOtherAgent && WRITE_ACTIONS.has(publicAction)) {
			if (lifecycle.bridge?.route) {
				try {
					const routed = await lifecycle.bridge.route(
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
					if (!sharedNotesUnavailable(error)) throw error;
				}
			}
		}

		if (!WRITE_ACTIONS.has(publicAction)) {
			let serverResponse: Record<string, unknown>;
			try {
				serverResponse = await executeServerNotes(
					ctx,
					agent,
					serverRequest,
					signal,
				);
			} catch (error) {
				if (
					publicAction === "read" &&
					!shared &&
					isOtherAgent &&
					error instanceof Error &&
					error.message.startsWith("Note not found:")
				) {
					const local = await tryLocalSharedNotes(
						callId,
						raw,
						signal,
						ctx,
						true,
					);
					if (local) return local;
				}
				throw error;
			}
			if (
				(publicAction === "list" || publicAction === "search") &&
				!shared &&
				isOtherAgent &&
				serverRequest["cursor"] === undefined &&
				Array.isArray(serverResponse["results"]) &&
				serverResponse["results"].length === 0
			) {
				const local = await tryLocalSharedNotes(callId, raw, signal, ctx, true);
				if (local) return local;
			}
			return noteResult(serverResponse);
		}

		const serverResponse = await executeServerNotes(
			ctx,
			agent,
			serverRequest,
			signal,
		);
		const parsed =
			typeof serverResponse["path"] === "string"
				? parseCanonicalNotePath(serverResponse["path"])
				: undefined;
		const relPath =
			parsed?.relPath ?? canonicalPath(serverRequest["path"], agent);
		const canonical = parsed?.canonicalPath ?? `${agent}/notes/${relPath}`;
		const previous = collectNotes(store, ctx.sessionManager.getBranch()).get(
			relPath,
		);
		const now = Date.now();
		const createdAt = previous?.createdAt ?? now;
		const windowId = lifecycle.windows.current?.currentWindowId ?? "";

		if (publicAction === "delete") {
			if (serverResponse["deleted"] !== false || previous !== undefined) {
				appendNoteReceipt(
					pi,
					store,
					ctx,
					`${agent}/notes/`,
					relPath,
					"",
					"delete",
					createdAt,
					now,
					windowId,
					lifecycle.runId,
					shared,
				);
			}
		} else {
			const rawContent =
				typeof serverRequest["content"] === "string"
					? serverRequest["content"]
					: "";
			let receiptContent = rawContent;
			if (publicAction === "append") {
				let fullContent: string | undefined;
				try {
					fullContent = await readFullServerNote(ctx, canonical);
				} catch {
					// Already committed on the server; fall back to local branch state + chunk.
				}
				receiptContent =
					fullContent ?? appendNoteText(previous?.text, rawContent);
			}
			appendNoteReceipt(
				pi,
				store,
				ctx,
				`${agent}/notes/`,
				relPath,
				receiptContent,
				"replace",
				createdAt,
				now,
				windowId,
				lifecycle.runId,
				shared,
			);
		}

		return {
			...noteResult(serverResponse),
			details: shared
				? { codexHistoryNotes: {}, notesCompactionRouted: true }
				: {
						notesCompaction: {
							protocol: 1,
							saved: true,
							runId: lifecycle.runId,
						},
					},
		};
	}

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
		const identity = contextAgentIdentity(ctx);
		const agent = lifecycle.agent(ctx);
		if (signal?.aborted) throw new Error("Note operation cancelled");

		if (lifecycle.storage === "server") {
			return executeServerMode(
				callId,
				prepared,
				raw,
				identity,
				agent,
				signal,
				ctx,
			);
		}

		if (!shared) {
			const sharedResult = await tryLocalSharedNotes(
				callId,
				raw,
				signal,
				ctx,
				false,
			);
			if (sharedResult) return sharedResult;
		}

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
