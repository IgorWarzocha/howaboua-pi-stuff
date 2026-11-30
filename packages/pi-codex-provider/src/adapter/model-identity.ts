import type { Api, Model } from "@earendil-works/pi-ai";
import { isCodexTransportModel } from "@howaboua/pi-codex-wire/tool-route";
export { isCodexTransportModel };

export function isCanonicalCodexBaseUrl(
	value: string | null | undefined,
): boolean {
	if (!value?.trim()) return false;
	try {
		const url = new URL(value);
		const path = url.pathname.replace(/\/+$/, "");
		return (
			url.protocol === "https:" &&
			url.hostname === "chatgpt.com" &&
			url.port === "" &&
			url.username === "" &&
			url.password === "" &&
			url.search === "" &&
			url.hash === "" &&
			(path === "/backend-api" || path === "/backend-api/codex")
		);
	} catch {
		return false;
	}
}

export function isCanonicalCodexSubscriptionModel(
	model: Model<Api> | undefined,
): boolean {
	return Boolean(
		isCodexTransportModel(model) && isCanonicalCodexBaseUrl(model.baseUrl),
	);
}

export function isStandardCodexSubscriptionModel(
	model: Model<Api> | undefined,
): boolean {
	return (
		model?.provider === "openai-codex" &&
		isCanonicalCodexSubscriptionModel(model)
	);
}

/** Automatic preserves the historical verbosity scope; it does not opt in to passthrough. */
export function prefersResponsesVerbosityOverride(model: Model<Api>): boolean {
	const provider = model.provider.toLowerCase();
	const api = model.api.toLowerCase();
	const id = model.id.toLowerCase();
	return (
		provider.includes("codex") ||
		api.includes("codex") ||
		id.includes("codex") ||
		(provider.includes("openai") && id.includes("gpt")) ||
		((provider.includes("copilot") || api.includes("copilot")) &&
			id.includes("gpt"))
	);
}
