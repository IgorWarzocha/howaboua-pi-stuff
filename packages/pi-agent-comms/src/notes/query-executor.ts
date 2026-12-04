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
import { normalizeNoteParams, readNotes } from "./note-query.js";
import { collectNotes, mutateLocalNote } from "./notes.js";
import { isNoteSave } from "./query-input.js";
import { executeServerNotes } from "./server-client.js";
import { browseServerNotes, publishServerNote } from "./server-notes.js";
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

const MUTATION_ACTIONS = new Set(["write", "append", "delete"]);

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
	const mutationResult = (
		payload: unknown,
		request: Record<string, unknown>,
	) => {
		const output = noteResult(payload);
		if (shared)
			output.details = { codexHistoryNotes: {}, notesCompactionRouted: true };
		else if (isNoteSave(request))
			output.details = {
				notesCompaction: { protocol: 1, saved: true, runId: lifecycle.runId },
			};
		return output;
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

		if (!shared && isOtherAgent && MUTATION_ACTIONS.has(publicAction)) {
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

		const filter = serverRequest["agent"];
		const ownFilter = filter === agent || filter === "me";
		const globalFilter =
			filter === undefined ||
			filter === "/" ||
			filter === "all" ||
			filter === "*";
		const browse = publicAction === "list" || publicAction === "search";
		const path = serverRequest["path"];
		const absolute = typeof path === "string" && path.startsWith("/");
		const ownRead =
			publicAction === "read" &&
			(absolute
				? parseCanonicalNotePath(path)?.agent === agent &&
					(ownFilter || globalFilter)
				: ownFilter || filter === undefined);
		if (ownRead || (browse && ownFilter)) {
			const params = normalizeNoteParams(serverRequest, agent);
			return noteResult(
				readNotes(
					collectNotes(store, ctx.sessionManager.getBranch()),
					params,
					agent,
				),
			);
		}
		if (browse && globalFilter)
			return noteResult(
				await browseServerNotes(ctx, store, agent, serverRequest, signal),
			);

		if (!MUTATION_ACTIONS.has(publicAction)) {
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
				browse &&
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

		return mutationResult(
			await publishServerNote(
				pi,
				ctx,
				store,
				lifecycle,
				agent,
				serverRequest,
				signal,
				shared,
			),
			serverRequest,
		);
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
			return mutationResult(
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
				params,
			);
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
