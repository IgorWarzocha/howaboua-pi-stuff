import type { Api, Usage } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type CodexAuxiliaryUsageKind =
	| "codex_native_summary"
	| "codex_generated_keepalive";

export function appendCodexAuxiliaryUsage(
	pi: Pick<ExtensionAPI, "appendUsage">,
	kind: CodexAuxiliaryUsageKind,
	response: { api: Api; provider: string; model: string; usage: Usage },
): void {
	const { api, provider, model, usage } = response;
	if (usage.totalTokens > 0 || usage.cost.total > 0)
		pi.appendUsage({ kind, provider, model, usage, note: `api: ${api}` });
}
