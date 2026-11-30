import type {
	ClosureStatus,
	ThreadStatus,
	ThreadTarget,
} from "./thread-client.ts";

export type StatusAction =
	| { action: "set_status"; status: ThreadStatus }
	| { action: "queue_thread"; status: ClosureStatus }
	| { action: "retry_queue" }
	| { action: "cancel_queue" };

export function statusActions({ status, queue }: ThreadTarget): StatusAction[] {
	if (queue) {
		if (queue.state === "failed")
			return [{ action: "retry_queue" }, { action: "cancel_queue" }];
		return [{ action: "cancel_queue" }];
	}
	return status === "open"
		? [
				{ action: "set_status", status: "completed" },
				{ action: "set_status", status: "abandoned" },
				{ action: "queue_thread", status: "completed" },
				{ action: "queue_thread", status: "abandoned" },
			]
		: [{ action: "set_status", status: "open" }];
}

export function statusActionLabel(choice: StatusAction): string {
	switch (choice.action) {
		case "set_status":
			return {
				completed: "Complete now",
				abandoned: "Abandon now",
				open: "Reopen",
			}[choice.status];
		case "queue_thread":
			return choice.status === "completed"
				? "Queue completion"
				: "Queue abandonment";
		case "retry_queue":
			return "Retry queued closure";
		case "cancel_queue":
			return "Cancel queued closure";
	}
}
