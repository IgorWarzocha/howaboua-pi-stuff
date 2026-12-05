import type { SimpleStreamOptions } from "@earendil-works/pi-ai";

export function codexCacheSessionId(
	options?: Pick<SimpleStreamOptions, "cacheRetention" | "sessionId">,
): string | undefined {
	return options?.cacheRetention === "none" ? undefined : options?.sessionId;
}
