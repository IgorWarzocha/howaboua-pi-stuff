import type { VoiceContextModel } from "../types.ts";

export function parseModelReference(
	value: unknown,
): VoiceContextModel | undefined {
	if (typeof value !== "string") return undefined;
	const slash = value.indexOf("/");
	if (slash < 1) return undefined;
	const provider = value.slice(0, slash);
	const modelId = value.slice(slash + 1);
	if (
		!modelId ||
		[provider, modelId].some(
			(part) => part !== part.trim() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(part),
		)
	)
		return undefined;
	return { provider, modelId };
}

export function modelReference({
	provider,
	modelId,
}: VoiceContextModel): string {
	return `${provider}/${modelId}`;
}

export function normalizeTextContextModel(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const model = value.trim();
	if (model === "current" || model === "off" || parseModelReference(model))
		return model;
	return undefined;
}

export function normalizeTaskDelegationModel(
	value: unknown,
): string | undefined {
	if (typeof value !== "string") return undefined;
	const model = value.trim();
	if (model === "default" || model === "current" || parseModelReference(model))
		return model;
	return undefined;
}
