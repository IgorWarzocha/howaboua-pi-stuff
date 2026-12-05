export const BOARD_SUMMARY_REASONING = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
] as const;

export interface SummaryModelSelection {
	provider: string;
	model: string;
	reasoning?: (typeof BOARD_SUMMARY_REASONING)[number];
}

export function resolveSummaryModel(
	ref: string | undefined,
	level: string | undefined,
): SummaryModelSelection | undefined {
	const [, provider, model] =
		typeof ref === "string" ? (ref.match(/^([^/\s]+)\/([^\s]+)$/) ?? []) : [];
	if (ref !== undefined && (!provider || !model))
		throw new Error("Summary model must be PROVIDER/MODEL");
	if (
		provider &&
		model &&
		(Buffer.byteLength(provider) > 1024 || Buffer.byteLength(model) > 1024)
	)
		throw new Error(
			"Summary provider and model IDs must be at most 1024 UTF-8 bytes each",
		);
	const reasoning = BOARD_SUMMARY_REASONING.find((value) => value === level);
	if (level !== undefined && reasoning === undefined)
		throw new Error(
			`Summary reasoning must be ${BOARD_SUMMARY_REASONING.join("|")}`,
		);
	if (reasoning !== undefined && !model)
		throw new Error("Specify a summary model when setting reasoning");
	if (provider && model)
		return {
			provider,
			model,
			...(reasoning === undefined ? {} : { reasoning }),
		};
}
