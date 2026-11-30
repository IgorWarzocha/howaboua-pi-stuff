import type { ThreadDetail } from "@howaboua/agent-comms-core/archive";
import type { BoardServerClient } from "./servers.ts";

export type ThreadStatus = ThreadDetail["status"];
export type ClosureStatus = Exclude<ThreadStatus, "open">;
type ThreadQueue = NonNullable<ThreadDetail["queue"]>;

export interface ThreadTarget {
	client: BoardServerClient;
	boardId: string;
	threadId: string;
	channel: string;
	preview: string;
	status: ThreadStatus;
	queue: ThreadQueue | null;
}

export type ThreadActionResult =
	| ThreadStatus
	| "deleted"
	| "queued"
	| "queue cancelled";

export function validateThreadAuthor(author: string): void {
	if (!/^[a-zA-Z0-9_-]{1,64}$/.test(author))
		throw new Error(
			"Use 1 to 64 letters, numbers, underscores or hyphens for the author label.",
		);
}

export async function setThreadStatus(
	target: ThreadTarget,
	status: ThreadStatus,
	author: string | undefined,
	comment: string,
	model: string | undefined,
	invocationId: string,
	signal: AbortSignal,
): Promise<void> {
	const result = await target.client.admin(
		target.boardId,
		{
			op: "set_status",
			thread_id: target.threadId,
			status,
			comment,
		},
		author,
		invocationId,
		model,
		signal,
	);
	if (
		result["thread_id"] !== target.threadId ||
		result["status"] !== status ||
		typeof result["message_id"] !== "string" ||
		!result["message_id"]
	)
		throw new Error(
			"Server returned an invalid status receipt. Refresh before retrying.",
		);
}

export async function deleteThread(
	target: ThreadTarget,
	author: string | undefined,
	invocationId: string,
	signal: AbortSignal,
): Promise<void> {
	const result = await target.client.admin(
		target.boardId,
		{
			op: "delete_thread",
			thread_id: target.threadId,
		},
		author,
		invocationId,
		undefined,
		signal,
	);
	if (result["thread_id"] !== target.threadId || result["deleted"] !== true)
		throw new Error(
			"Server returned an invalid deletion receipt. Refresh before retrying.",
		);
}

type QueueAction =
	| {
			action: "queue_thread";
			status: ClosureStatus;
			comment: string;
			model: string | undefined;
	  }
	| { action: "retry_queue" | "cancel_queue" };

export async function changeThreadQueue(
	target: ThreadTarget,
	author: string | undefined,
	operation: QueueAction,
	signal: AbortSignal,
): Promise<void> {
	const op = operation.action;
	const result = await target.client.admin(
		target.boardId,
		operation.action === "queue_thread"
			? {
					op,
					thread_id: target.threadId,
					status: operation.status,
					comment: operation.comment,
				}
			: { op, thread_id: target.threadId },
		author,
		undefined,
		operation.action === "queue_thread" ? operation.model : undefined,
		signal,
	);
	if (
		result["thread_id"] !== target.threadId ||
		(op === "cancel_queue"
			? result["cancelled"] !== true
			: result["state"] !== "queued")
	)
		throw new Error(
			"Server returned an invalid queue receipt. Refresh before retrying.",
		);
}
