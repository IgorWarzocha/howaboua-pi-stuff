import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { preparePolicyMessage, sendPolicyMessage } from "../delivery.js";
import { binding } from "../identity.js";
import type { BoardEnvelope } from "../protocol.js";

export const EXTERNAL_NOTICE = "shepherdr-board-external-notice";
type Notice = Extract<BoardEnvelope, { operation: "board-notify" }>["notice"];
const MAX_PENDING = 16;

export function externalNotice(notice: Notice) {
	return (
		notice.author.startsWith("/external/") ||
		notice.author.startsWith("/session/")
	);
}

/** Durable admission comes from Pi's recorded custom message, not a steer queue. */
export class BoardExternalAdmission {
	private readonly pi: ExtensionAPI;
	private readonly seen: (ctx: ExtensionContext) => readonly string[];
	private readonly record: (ctx: ExtensionContext, ids: string[]) => void;
	private readonly pending = new Map<string, Notice>();
	private readonly offered = new Set<string>();
	private continued = false;

	constructor(
		pi: ExtensionAPI,
		seen: BoardExternalAdmission["seen"],
		record: BoardExternalAdmission["record"],
	) {
		this.pi = pi;
		this.seen = seen;
		this.record = record;
		const boundary = (ctx: ExtensionContext) => {
			if (!this.pending.size || ctx.signal?.aborted || !binding(ctx).enabled)
				return;
			const seen = new Set(this.seen(ctx));
			const notices = [...this.pending.values()].filter(
				(notice) => !seen.has(notice.message_id),
			);
			this.pending.clear();
			if (!notices.length) return;
			for (const notice of notices) this.offered.add(notice.message_id);
			const shouldContinue = !this.continued;
			this.continued = true;
			return {
				entry: {
					type: "custom_message" as const,
					...preparePolicyMessage(this.message(ctx, notices)),
				},
				continue: shouldContinue,
			};
		};
		pi.on("turn_end", (event, ctx) => {
			if (event.outcome !== "completed") return;
			const next = boundary(ctx);
			if (next)
				return {
					entries: [...event.entries, next.entry],
					continue: event.continue || next.continue,
				};
		});
		pi.on("agent_before_settle", (event, ctx) => {
			if (event.outcome !== "completed") return;
			const next = boundary(ctx);
			if (next)
				return {
					entries: [...event.entries, next.entry],
					continue: event.continue || next.continue,
				};
		});
		const reset = () => {
			this.pending.clear();
			this.offered.clear();
			this.continued = false;
		};
		pi.on("session_start", reset);
		const finish = (_event: unknown, ctx: ExtensionContext) => {
			this.recordAccepted(ctx, this.offered);
			reset();
		};
		pi.on("session_shutdown", finish);
		pi.on("agent_settled", finish);
	}

	stage(notice: Notice) {
		if (this.pending.has(notice.message_id)) return true;
		if (this.pending.size >= MAX_PENDING) return false;
		this.pending.set(notice.message_id, notice);
		return true;
	}

	deliverIdle(ctx: ExtensionContext, notice: Notice) {
		if (!ctx.isIdle() || !binding(ctx).enabled) return;
		if (
			!ctx.sessionManager
				.getEntries()
				.some(
					(entry) =>
						entry.type === "message" &&
						(entry.message.role === "user" ||
							entry.message.role === "assistant"),
				)
		)
			return;
		if (this.seen(ctx).includes(notice.message_id)) return;
		sendPolicyMessage(this.pi, this.message(ctx, [notice]), {
			triggerTurn: false,
		});
		this.recordAccepted(ctx, [notice.message_id]);
	}

	private recordAccepted(ctx: ExtensionContext, offered: Iterable<string>) {
		const candidates = [...offered];
		if (!candidates.length) return;
		// Native seen entries survive Notes pruning of retired custom messages.
		const admitted = new Set(this.seen(ctx));
		this.record(
			ctx,
			candidates.filter((id) => admitted.has(id)),
		);
	}

	private message(ctx: ExtensionContext, notices: readonly Notice[]) {
		const { boardId, agentName } = binding(ctx);
		const threads = [...new Set(notices.map((notice) => notice.thread_id))];
		return {
			customType: EXTERNAL_NOTICE,
			content: `Unread Board updates. Read task-relevant threads by thread_id: ${threads.join(", ")}.`,
			display: true,
			details: {
				boardId,
				agentName,
				ids: notices.map((notice) => notice.message_id),
			},
		};
	}
}
