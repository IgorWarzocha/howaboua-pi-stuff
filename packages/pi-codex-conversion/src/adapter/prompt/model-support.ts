export interface ToolkitModelDescriptor {
	provider: string;
	api: string;
	id: string;
}

export function isResponsesModel(
	model: Partial<ToolkitModelDescriptor> | null | undefined,
): boolean {
	if (!model) return false;
	return (model.api ?? "").toLowerCase().includes("responses");
}

// Preserve the historical preference only when Automatic was explicitly selected.
export function isPreferredToolkitModel(
	model: Partial<ToolkitModelDescriptor> | null | undefined,
): boolean {
	if (!model) return false;

	const provider = (model.provider ?? "").toLowerCase();
	const api = (model.api ?? "").toLowerCase();
	const id = (model.id ?? "").toLowerCase();
	const isCopilotGpt =
		(provider.includes("copilot") || api.includes("copilot")) &&
		id.includes("gpt");
	return (
		provider.includes("codex") ||
		api.includes("codex") ||
		id.includes("codex") ||
		(provider.includes("openai") && id.includes("gpt")) ||
		isCopilotGpt
	);
}
