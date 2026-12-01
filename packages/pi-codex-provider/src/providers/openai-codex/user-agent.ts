import { formatUserAgent, type ClientIdentity } from "@earendil-works/pi-ai";

export function resolveCodexUserAgent(
	identity: ClientIdentity | undefined,
): string | undefined {
	// Keep the Codex default unless the host specifies a Pi User-Agent or version.
	if (identity?.userAgent !== undefined || identity?.version !== undefined) {
		return formatUserAgent(identity);
	}
	return undefined;
}
