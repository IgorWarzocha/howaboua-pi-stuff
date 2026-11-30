import {
	formatUserAgent,
	type ClientIdentity,
} from "@earendil-works/pi-ai/utils/identity";
import type { ProviderHeaders } from "@earendil-works/pi-ai";

export {
	extractAccountId,
	resolveCodexUrl,
	resolveCodexWebSocketUrl,
	createCodexRequestId,
	buildCodexModelDiscoveryHeaders,
	buildSSEHeaders,
	buildWebSocketHeaders,
	headersToRecord,
} from "@howaboua/pi-codex-wire/headers";

export function resolveCodexUserAgent(
	identity: ClientIdentity | undefined,
): string | undefined {
	// Keep the Codex default unless the host specifies a Pi User-Agent or version.
	if (identity?.userAgent !== undefined || identity?.version !== undefined) {
		return formatUserAgent(identity);
	}
	return undefined;
}

export function addCodexCacheAffinity(
	headers: ProviderHeaders,
	cacheAffinityId: string | undefined,
): void {
	if (
		cacheAffinityId &&
		!Object.keys(headers).some((name) => name.toLowerCase() === "session-id")
	)
		headers["session-id"] = cacheAffinityId;
}
