export const PREVIEW_CHARS = 400;
export const BROWSE_PAGE_LIMIT = 20;

export interface PostRecord {
	message_id: string;
	channel_name: string;
	author: string;
	thread_id: string;
	created_at: string;
	text: string;
}

export const POST_COLUMNS =
	"id AS message_id,channel AS channel_name,author,root AS thread_id,created_at,text";

export function metadata({ text: _text, ...value }: PostRecord) {
	return value;
}

/** Required by Pi NoticeSchema (`truncated` is always present). */
export function preview(post: PostRecord, chars: number) {
	const text = Array.from(post.text);
	return {
		...metadata(post),
		text_preview: text.slice(0, chars).join(""),
		n_chars: text.length,
		truncated: text.length > chars,
	};
}

export function compactPreview(
	post: PostRecord,
	chars: number,
	omit?: readonly ("channel_name" | "thread_id")[],
) {
	const text = Array.from(post.text);
	const base = metadata(post);
	return {
		message_id: base.message_id,
		...(omit?.includes("channel_name")
			? {}
			: { channel_name: base.channel_name }),
		author: base.author,
		...(omit?.includes("thread_id") ? {} : { thread_id: base.thread_id }),
		created_at: base.created_at,
		text_preview: text.slice(0, chars).join(""),
		n_chars: text.length,
		...(text.length > chars ? { truncated: true } : {}),
	};
}

export function fullPost(
	post: PostRecord,
	omit?: readonly ("channel_name" | "thread_id")[],
) {
	return {
		message_id: post.message_id,
		...(omit?.includes("channel_name")
			? {}
			: { channel_name: post.channel_name }),
		author: post.author,
		...(omit?.includes("thread_id") ? {} : { thread_id: post.thread_id }),
		created_at: post.created_at,
		text: post.text,
	};
}

export function encodeCursor(payload: Record<string, unknown>): string {
	return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(
	cursor: string | undefined,
): Record<string, unknown> | undefined {
	if (cursor === undefined) return undefined;
	try {
		const bytes = Buffer.from(cursor, "base64url");
		if (!cursor || bytes.toString("base64url") !== cursor)
			throw new Error("Invalid cursor");
		const parsed: unknown = JSON.parse(bytes.toString("utf8"));
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
			throw new Error("Invalid cursor");
		return parsed as Record<string, unknown>;
	} catch {
		throw new Error("Invalid cursor");
	}
}

export function readCursorInt(
	cursor: Record<string, unknown> | undefined,
	key: string,
	min = 0,
): number | undefined {
	if (!cursor || !(key in cursor) || cursor[key] === undefined)
		return undefined;
	const value = cursor[key];
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min)
		throw new Error("Invalid cursor");
	return value;
}

export function assertCursorKeys(
	cursor: Record<string, unknown> | undefined,
	allowed: readonly string[],
): void {
	if (!cursor) return;
	for (const key of Object.keys(cursor)) {
		if (!allowed.includes(key)) throw new Error("Invalid cursor");
	}
}

export function sliceCharsToFitBytes(
	chars: readonly string[],
	start: number,
	maxBytes: number,
): { text: string; nextOffset: number } {
	if (start >= chars.length) return { text: "", nextOffset: start };
	let low = start + 1;
	let high = chars.length;
	let bestEnd = low;
	while (low <= high) {
		const mid = Math.floor((low + high) / 2);
		const candidate = chars.slice(start, mid).join("");
		if (Buffer.byteLength(JSON.stringify(candidate)) <= maxBytes) {
			bestEnd = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return {
		text: chars.slice(start, bestEnd).join(""),
		nextOffset: bestEnd,
	};
}

export function packPage<T>(
	items: readonly T[],
	maxItems: number,
	hasMoreRows: boolean,
	maxBytes: number,
	makeCursor: (returnedCount: number, lastItem: T) => Record<string, unknown>,
	remainingCount?: (returnedCount: number) => number,
) {
	const capped = items.slice(0, maxItems);
	const results: T[] = [];
	for (const item of capped) {
		const next = [...results, item];
		const extraRows = hasMoreRows || next.length < items.length;
		const rem = remainingCount && extraRows ? remainingCount(next.length) : 0;
		const candidate = {
			results: next,
			n_returned: next.length,
			...(rem > 0 ? { remaining: rem } : {}),
			...(extraRows
				? {
						has_more: true,
						next_cursor: encodeCursor(makeCursor(next.length, item)),
					}
				: {}),
		};
		if (
			results.length > 0 &&
			Buffer.byteLength(JSON.stringify(candidate)) > maxBytes
		)
			break;
		results.push(item);
	}
	const has_more = hasMoreRows || results.length < items.length;
	const last = results.at(-1);
	const remaining =
		remainingCount && has_more ? remainingCount(results.length) : 0;
	return {
		results,
		n_returned: results.length,
		...(remaining > 0 ? { remaining } : {}),
		...(has_more && last !== undefined
			? {
					has_more: true,
					next_cursor: encodeCursor(makeCursor(results.length, last)),
				}
			: {}),
	};
}
