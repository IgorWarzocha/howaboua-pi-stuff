import type { BoardParams } from "./contract.ts";
import { minuteTimestamp } from "./timestamps.ts";

export const MAX_BROWSE_BYTES = 16_000;
export const MAX_READ_BYTES = 28_000;
export const MAX_MUTATION_BYTES = 8_000;

const MUTATION_BUDGET_ERROR =
	"Board acknowledgement exceeds budget. No change.";

export function emptyBoardResult(params: BoardParams) {
	if (
		params.action === "list" &&
		params.of === undefined &&
		params.channel === undefined &&
		params.query === undefined &&
		params.cursor === undefined
	)
		return { channels: [], threads: [] };
	return { results: [], n_returned: 0 };
}

export function serializeBoardResult(
	value: unknown,
	options: boolean | { beforeCommit?: boolean; maxBytes?: number } = false,
): string {
	const beforeCommit =
		typeof options === "boolean" ? options : (options.beforeCommit ?? false);
	const maxBytes =
		typeof options === "boolean"
			? options
				? MAX_MUTATION_BYTES
				: MAX_READ_BYTES
			: (options.maxBytes ??
				(beforeCommit ? MAX_MUTATION_BYTES : MAX_READ_BYTES));
	const text = JSON.stringify(value, (key, entry) =>
		(key === "created_at" || key === "last_activity_at") &&
		typeof entry === "string"
			? minuteTimestamp(entry)
			: entry,
	);
	if (Buffer.byteLength(text) > maxBytes)
		throw new Error(
			beforeCommit ? MUTATION_BUDGET_ERROR : "Board result exceeds budget.",
		);
	return text;
}

/** Keep the runtime's full acknowledgements out of native and nested tool output. */
export function serializeBoardToolResult(
	value: unknown,
	action: BoardParams["action"] | undefined,
): string {
	if (!value || typeof value !== "object" || Array.isArray(value))
		return serializeBoardResult(value);
	const result: Record<string, unknown> = { ...value };
	if (action === "post" || action === "reply" || action === "status") {
		delete result["author"];
		delete result["created_at"];
	}
	return serializeBoardResult(result);
}

export function checkMutationBudget(caller: string, params: BoardParams) {
	// Native acknowledgement reserve, checked before opening or creating storage.
	const target = params.agent ?? "";
	if (
		2048 + Buffer.byteLength(caller) + Buffer.byteLength(target) >
		MAX_MUTATION_BYTES
	)
		throw new Error(MUTATION_BUDGET_ERROR);
}
