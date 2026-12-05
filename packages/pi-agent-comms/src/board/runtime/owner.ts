import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	agentPath,
	type BoardParams,
	boardHelp,
	parseBoardRequest,
} from "../contract.js";
import {
	binding,
	boardAliases,
	type BoardBinding,
	members,
} from "../identity.js";
import type { BoardAdapter } from "../integration.js";
import type { BoardEnvelope } from "../protocol.js";
import type { BoardSummarizer } from "../summarizer.js";
import { BoardExternalNotices } from "./external-notices.js";
import type { BoardTurns } from "./turns.js";

type Notice = Extract<BoardEnvelope, { operation: "board-notify" }>["notice"];

/** Owner execution begins at membership validation; archive commit precedes delivery. */
export class BoardOwner {
	private readonly getTurns: () => BoardTurns;
	private readonly getSummarizer: () => BoardSummarizer;
	private readonly adapter: () => BoardAdapter;
	private readonly external: BoardExternalNotices;
	private readonly notify: (
		ctx: ExtensionContext,
		request: BoardEnvelope,
		signal?: AbortSignal,
	) => Promise<unknown>;
	constructor(
		turns: () => BoardTurns,
		summarizer: () => BoardSummarizer,
		adapter: () => BoardAdapter,
		notify: (
			ctx: ExtensionContext,
			request: BoardEnvelope,
			signal?: AbortSignal,
		) => Promise<unknown>,
	) {
		this.getTurns = turns;
		this.getSummarizer = summarizer;
		this.adapter = adapter;
		this.notify = notify;
		this.external = new BoardExternalNotices(
			() => this.getTurns().active.size > 0,
			(ctx, notice, recipients, signal) => {
				const own = binding(ctx);
				const turns = this.getTurns();
				const active = new Map(turns.active);
				if (!active.has(own.agentName) && recipients.includes(own.agentName))
					turns.deliverIdleExternal(ctx, notice);
				return this.dispatchNotice(
					ctx,
					own,
					members(ctx),
					active,
					notice,
					recipients,
					signal,
				);
			},
		);
	}
	refreshExternal(ctx: ExtensionContext) {
		const own = binding(ctx);
		if (!own.enabled || own.upstream || own.sessionId !== own.rootSessionId)
			return this.external.stop();
		return this.external.refresh(
			ctx,
			own,
			members(ctx).map((member) => member.agentName),
			boardAliases(ctx),
		);
	}
	stopExternal() {
		return this.external.stop();
	}
	async execute(
		ctx: ExtensionContext,
		request: BoardEnvelope,
	): Promise<unknown> {
		const own = binding(ctx);
		if (!("caller" in request)) throw new Error("Invalid board owner request");
		const directory = members(ctx);
		const caller = directory.find(
			(member) =>
				member.sessionId === request.caller.sessionId &&
				member.agentName === request.caller.agentName,
		);
		if (
			!caller ||
			request.caller.boardId !== own.boardId ||
			request.caller.databasePath !== own.databasePath
		)
			throw new Error("Caller not bound to this board");
		if (
			request.operation === "board-unregister" ||
			request.operation === "board-register"
		) {
			const result = await this.adapter().commitDirectory(
				own,
				directory,
				caller,
				request,
			);
			await this.refreshExternal(ctx);
			return result;
		}
		if (request.operation === "board-active") {
			if (own.enabled) this.getTurns().register(caller, request);
			return true;
		}
		if (request.operation === "board-catchup")
			return own.enabled
				? (
						await import("@howaboua/agent-comms-core/pi")
					).readPiSubscribedUpdates(caller, request.seen, boardAliases(ctx))
				: [];
		if (request.operation !== "board-call")
			throw new Error("Invalid board owner operation");
		const params = parseBoardRequest(request.params);
		if (params.action === undefined)
			return { ...boardHelp, enabled: own.enabled };
		if (!own.enabled)
			throw new Error("Board is off; the user can enable it with /board on");
		const prepared: BoardParams =
			params.author === undefined
				? params
				: {
						...params,
						author: agentPath(
							params.author,
							caller.legacyAgentName ?? caller.agentName,
						),
					};
		const active = new Map(this.getTurns().active);
		const { executePiBoard } = await import("@howaboua/agent-comms-core/pi");
		const result = await executePiBoard(
			caller,
			directory.map((member) => member.agentName),
			prepared,
			request.requestId,
			boardAliases(ctx, params.board),
		);
		if (
			params.action === "post" &&
			"value" in result &&
			result.value &&
			typeof result.value === "object" &&
			"channel_created" in result.value &&
			result.value.channel_created === true
		)
			await this.refreshExternal(ctx);
		if ("notice" in result && result.notice) {
			// Replayed mutations have no notice: never start or cancel twice for a retry.
			if (params.action === "status") {
				if (params.status === "open")
					this.getSummarizer().cancel(own.boardId, result.notice.thread_id);
				else
					this.getSummarizer().start(
						ctx,
						own,
						result.notice.thread_id,
						result.notice.message_id,
					);
			}
			await this.dispatchNotice(
				ctx,
				own,
				directory,
				active,
				result.notice,
				result.recipients,
			);
		}
		return result.value;
	}

	private async dispatchNotice(
		ctx: ExtensionContext,
		own: BoardBinding,
		directory: BoardBinding[],
		active: BoardTurns["active"],
		notice: Notice,
		recipients: readonly string[],
		signal?: AbortSignal,
	) {
		for (let start = 0; start < recipients.length; start += 16) {
			if (signal?.aborted) return;
			await Promise.all(
				recipients.slice(start, start + 16).map(async (target) => {
					const turn = active.get(target);
					if (!turn) return;
					const route: string[] = [];
					let member = directory.find(
						(entry) => entry.sessionId === turn.sessionId,
					);
					while (
						member &&
						member.sessionId !== own.sessionId &&
						route.length < directory.length
					) {
						route.unshift(member.sessionId);
						member = directory.find(
							(entry) => entry.sessionId === member?.parentSessionId,
						);
					}
					if (member?.sessionId !== own.sessionId) return;
					try {
						await this.notify(
							ctx,
							{
								operation: "board-notify",
								boardId: own.boardId,
								target,
								route,
								...turn,
								notice,
							},
							signal
								? AbortSignal.any([signal, AbortSignal.timeout(750)])
								: AbortSignal.timeout(750),
						);
					} catch {
						/* Committed posts succeed even when a running turn stops accepting. */
					}
				}),
			);
		}
	}
}
