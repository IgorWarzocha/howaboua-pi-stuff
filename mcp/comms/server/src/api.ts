import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import {
	AUTHOR_LABEL_PATTERN,
	BOARD_ACTIONS,
	BOARD_ID_PATTERN,
	type BoardAction,
	BoardStore,
	boardActionHelp,
	boardHelp,
	checkMutationBudget,
	MUTATIONS,
	NOTES_MUTATIONS,
	NotesStore,
	notesHelp,
	parseBoardRequest,
	parseNotesRequest,
	readBoardSettings,
	resolveSummaryModel,
	SESSION_REF,
	type ThreadStatus,
	validateMutation,
} from "@howaboua/agent-comms-core";
import { closeArchiveThread } from "./archive-closure.ts";
import {
	executeLocalViewerMutation,
	executeLocalViewerQuery,
	type LocalViewerContext,
} from "./viewer-api.ts";

export { BOARD_SUMMARY_REASONING } from "@howaboua/agent-comms-core";

export interface CommsClientOptions {
	archivePath: string;
	notesPath?: string;
	boardId?: string;
	/** Local attribution label, not a Pi identity. Defaults to agent-comms. */
	author?: string;
	/** Registered host session ref. */
	sessionRef?: string;
	/** Load local summary defaults for the selected board. */
	useSavedSettings?: boolean;
	summary?: {
		/** Pi provider and model ID, separated by the first slash. */
		model?: string;
		reasoning?: string;
	};
}

const piOnlyFields = ["board", "agent"];

export type BoardAdminOperation =
	| {
			op: "set_status";
			thread_id: string;
			status: ThreadStatus;
			comment: string;
	  }
	| { op: "delete_thread"; thread_id: string }
	| {
			op: "queue_thread";
			thread_id: string;
			status: Exclude<ThreadStatus, "open">;
			comment: string;
	  }
	| { op: "cancel_queue"; thread_id: string }
	| { op: "retry_queue"; thread_id: string };

export async function listBoardSummaryModels(signal?: AbortSignal) {
	return (await import("./pi-summary.ts")).listBoardSummaryModels(signal);
}

function requireUuid(value: unknown, field: string): string {
	if (
		typeof value !== "string" ||
		!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
			value,
		)
	)
		throw new Error(`${field} must be a full UUID`);
	return value.toLowerCase();
}

function parseAdminOperation(input: unknown): BoardAdminOperation {
	if (!input || typeof input !== "object" || Array.isArray(input))
		throw new Error("Expected an admin operation object");
	const record = input as Record<string, unknown>;
	const op = record["op"];
	const thread_id = requireUuid(record["thread_id"], "thread_id");
	if (op === "delete_thread" || op === "cancel_queue" || op === "retry_queue")
		return { op, thread_id };
	const comment = record["comment"];
	if (typeof comment !== "string") throw new Error("comment must be a string");
	if (op === "set_status") {
		const status = record["status"];
		if (status !== "open" && status !== "completed" && status !== "abandoned")
			throw new Error("Invalid thread status");
		return { op, thread_id, status, comment };
	}
	if (op === "queue_thread") {
		const status = record["status"];
		if (status !== "completed" && status !== "abandoned")
			throw new Error("queue_thread requires completed or abandoned status");
		return { op, thread_id, status, comment };
	}
	throw new Error("Unknown admin operation");
}

function extractSessionActor(
	request: unknown,
	defaultActor: string,
	pinnedSessionRef: string | undefined,
): { actor: string; inner: unknown } {
	let actor = defaultActor;
	let inner = request;
	if (request && typeof request === "object" && !Array.isArray(request)) {
		const { session, session_ref, ...rest } = request as Record<
			string,
			unknown
		>;
		if (
			session !== undefined &&
			session_ref !== undefined &&
			session !== session_ref
		)
			throw new Error("Conflicting session values provided");
		const chosen = session ?? session_ref;
		if (chosen !== undefined) {
			if (
				typeof chosen !== "string" ||
				!SESSION_REF.test(chosen) ||
				(pinnedSessionRef !== undefined && pinnedSessionRef !== chosen)
			)
				throw new Error("Use your host-provided session");
			actor = chosen;
		}
		inner = rest;
	}
	return { actor, inner };
}

/** Bind action execution to explicit Board & Notes filesystem archives. */
export function createCommsClient(options: CommsClientOptions) {
	if (!options.archivePath)
		throw new Error("An explicit Comms archive path is required");
	const path = resolve(options.archivePath);
	const notesArchivePath = options.notesPath
		? resolve(options.notesPath)
		: join(dirname(path), "notes.sqlite");
	const { boardId, author = "agent-comms", summary, sessionRef } = options;
	if (boardId !== undefined && !BOARD_ID_PATTERN.test(boardId))
		throw new Error('Invalid board ID. Copy it from list(of="boards").');
	if (!AUTHOR_LABEL_PATTERN.test(author))
		throw new Error(
			"Author label must be 1-64 letters, digits, underscores or hyphens",
		);
	if (sessionRef !== undefined && !SESSION_REF.test(sessionRef))
		throw new Error("Use a registered session");
	if (sessionRef !== undefined && options.author !== undefined)
		throw new Error("Use either an author label or a registered session");
	const defaultActor = sessionRef ?? `/external/${author}`;
	const modelOverride = summary?.model;
	const reasoningOverride = summary?.reasoning;
	const savedSummary =
		options.useSavedSettings &&
		boardId !== undefined &&
		modelOverride === undefined
			? readBoardSettings().summary
			: null;
	const selected = resolveSummaryModel(
		modelOverride === undefined ? savedSummary?.model : modelOverride,
		reasoningOverride === undefined
			? savedSummary?.reasoning
			: reasoningOverride,
	);
	const actions: readonly BoardAction[] =
		boardId === undefined ? ["list"] : [...BOARD_ACTIONS];

	function describeActions(surface?: "mcp", actor = defaultActor) {
		return {
			board_id: boardId ?? null,
			author: boardId === undefined ? null : actor,
			actions:
				boardId === undefined
					? { list: "of=boards cursor?" }
					: Object.fromEntries(
							actions.map((action) => [
								action,
								boardActionHelp(action, piOnlyFields),
							]),
						),
			rules:
				boardId === undefined
					? {
							scope: 'list(of="boards") → pick board in client settings',
						}
					: {
							...(surface === "mcp"
								? {
										organization:
											"Channels: workstreams. Threads: focused topics. Reuse matches.",
										links:
											"Recipient has board access → link. Otherwise inline findings, state, next actions.",
									}
								: {}),
							...boardHelp.rules,
							status: selected
								? "completed|abandoned → nonblank text, queues summary. Closed → reopen before reply."
								: "completed|abandoned → nonblank text. Closed → reopen before reply.",
							subagents:
								"No inherited subscriptions. Delegating → pass channel or thread, instruct read or subscribe.",
							...(sessionRef === undefined
								? {
										session:
											"Pass host session → attributes posts and subscriptions. Attribution only, not auth.",
									}
								: {}),
						},
		};
	}

	async function call(
		request: unknown = {},
		invocationId?: unknown,
		signal?: AbortSignal,
		surface?: "mcp",
	): Promise<Record<string, unknown>> {
		signal?.throwIfAborted();
		const { actor, inner } = extractSessionActor(
			request,
			defaultActor,
			sessionRef,
		);
		request = inner;
		if (SESSION_REF.test(actor)) {
			if (boardId === undefined)
				throw new Error("Select a board to bind a session");
			const reader = new BoardStore(path, false);
			try {
				if (!reader.sessions.hasSession(boardId, actor))
					throw new Error("Session not registered in this board");
			} finally {
				reader.close();
			}
		}
		const params = parseBoardRequest(request, piOnlyFields);
		if (params.action === undefined) return describeActions(surface, actor);
		if (params.board !== undefined)
			throw new Error(
				"Select the board in client settings, not board in a request",
			);
		if (params.agent !== undefined)
			throw new Error("Use your session to change your own subscriptions");
		if (boardId === undefined) {
			if (params.action !== "list" || params.of !== "boards")
				throw new Error(
					'Select a board in client settings, or use list(of="boards")',
				);
			const store = new BoardStore(path, false);
			try {
				return store.read(undefined, params, false).value;
			} finally {
				store.close();
			}
		}
		if (params.author !== undefined && !params.author.startsWith("/"))
			throw new Error("Copy the full author reference from a post");

		if (!MUTATIONS.has(params.action)) {
			const store = new BoardStore(path, false);
			try {
				return store.read(boardId, params, true).value;
			} finally {
				store.close();
			}
		}

		validateMutation(params);
		checkMutationBudget(actor, params);
		const scope = {
			source: "archive",
			boardId,
			agentName: actor,
			invocationNamespace: actor,
			members: [],
		} as const;
		const requestId =
			typeof invocationId === "string" && invocationId
				? invocationId
				: randomUUID();
		const store = new BoardStore(path, true, [], boardId);
		try {
			return params.action === "status"
				? store.executeArchiveStatus(scope, params, requestId, selected)
				: store.execute(scope, params, requestId).value;
		} finally {
			store.close();
		}
	}

	async function admin(
		operationInput: unknown,
		invocationId?: unknown,
		signal?: AbortSignal,
	): Promise<Record<string, unknown>> {
		signal?.throwIfAborted();
		if (boardId === undefined)
			throw new Error("Admin operations require a selected board");
		const operation = parseAdminOperation(operationInput);
		const scope = {
			source: "archive",
			boardId,
			agentName: defaultActor,
			invocationNamespace: defaultActor,
			members: [],
		} as const;
		const requestId =
			typeof invocationId === "string" && invocationId
				? invocationId
				: randomUUID();
		if (operation.op === "delete_thread") {
			const store = new BoardStore(path, true, [], boardId);
			try {
				return store.adminDeleteThread(scope, operation.thread_id, requestId);
			} finally {
				store.close();
			}
		}
		if (operation.op === "cancel_queue") {
			const store = new BoardStore(path, true, [], boardId);
			try {
				return store.adminCancelQueue(boardId, operation.thread_id);
			} finally {
				store.close();
			}
		}
		if (operation.op === "retry_queue") {
			const store = new BoardStore(path, true, [], boardId);
			try {
				return store.adminRetryQueue(boardId, operation.thread_id);
			} finally {
				store.close();
			}
		}
		if (operation.op === "queue_thread") {
			if (!selected)
				throw new Error("Queueing a thread requires a summary model");
			if (!operation.comment.trim())
				throw new Error("Closing a thread requires nonblank text");
			const store = new BoardStore(path, true, [], boardId);
			try {
				return store.enqueueArchiveClosure(
					scope,
					{
						thread_id: operation.thread_id,
						status: operation.status,
						comment: operation.comment,
					},
					selected,
				);
			} finally {
				store.close();
			}
		}
		if (!operation.comment.trim())
			throw new Error("A nonblank status comment is required");
		if (operation.status === "open") {
			const store = new BoardStore(path, true, [], boardId);
			try {
				return store.execute(
					scope,
					{
						action: "status",
						thread: operation.thread_id,
						status: "open",
						text: operation.comment,
					},
					requestId,
				).value;
			} finally {
				store.close();
			}
		}
		return closeArchiveThread(
			path,
			scope,
			{
				thread_id: operation.thread_id,
				status: operation.status,
				comment: operation.comment,
			},
			requestId,
			selected,
			signal,
		);
	}

	function prepareQueuedClosures() {
		if (boardId === undefined)
			throw new Error("Processing the queue requires a selected board");
		const reader = new BoardStore(path, false);
		let cutoff: number;
		try {
			cutoff = reader.queue.startupCutoff(boardId);
		} finally {
			reader.close();
		}
		if (!cutoff) return undefined;
		return async (signal?: AbortSignal) => {
			const { runStartupQueue } = await import("./queue-worker.ts");
			await runStartupQueue(path, boardId, cutoff, signal);
		};
	}
	function describeNotesActions(actor = defaultActor) {
		return {
			agent: actor,
			actions: notesHelp.actions,
			rules: notesHelp.rules,
		};
	}

	async function callNotes(
		request: unknown = {},
		signal?: AbortSignal,
		_surface?: "mcp",
	): Promise<Record<string, unknown>> {
		signal?.throwIfAborted();
		const { actor, inner } = extractSessionActor(
			request,
			defaultActor,
			sessionRef,
		);
		const params = parseNotesRequest(inner);
		if (params.action === undefined) return describeNotesActions(actor);
		const writable = NOTES_MUTATIONS.has(params.action);
		const store = new NotesStore(notesArchivePath, writable);
		try {
			return store.execute(actor, params);
		} finally {
			store.close();
		}
	}

	const viewerContext: LocalViewerContext = {
		archivePath: path,
		notesPath: notesArchivePath,
		protocol: "agent-comms/local",
		defaultBoardId: boardId,
		defaultAuthor: options.author ?? "human",
		clientFor: (targetBoard, clientOpts) =>
			createCommsClient({
				archivePath: path,
				notesPath: notesArchivePath,
				...(targetBoard !== undefined ? { boardId: targetBoard } : {}),
				...(clientOpts?.author ? { author: clientOpts.author } : {}),
				...(clientOpts?.sessionRef
					? { sessionRef: clientOpts.sessionRef }
					: {}),
				...(clientOpts?.model ? { summary: { model: clientOpts.model } } : {}),
				...(options.useSavedSettings ? { useSavedSettings: true } : {}),
			}),
		listModels: listBoardSummaryModels,
	};

	return {
		actions: Object.freeze(actions),
		pinnedSession: sessionRef !== undefined,
		call,
		callNotes,
		admin,
		describeActions,
		describeNotesActions,
		prepareQueuedClosures,
		viewerQuery: (
			queryPath: string,
			params?: Record<string, string | undefined>,
			signal?: AbortSignal,
		) => executeLocalViewerQuery(viewerContext, queryPath, params, signal),
		viewerMutate: (
			method: string,
			mutatePath: string,
			body: unknown,
			signal?: AbortSignal,
		) =>
			executeLocalViewerMutation(
				viewerContext,
				method,
				mutatePath,
				body,
				signal,
			),
	};
}

export type CommsClient = ReturnType<typeof createCommsClient>;
