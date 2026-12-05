import type { AgentToolResult } from "@earendil-works/pi-coding-agent";

export type ImagegenUsage = NonNullable<AgentToolResult["usage"]>;

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function tokenCount(value: unknown): number | undefined {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
		? value
		: undefined;
}

function tokenUsage(value: unknown) {
	const data = record(value);
	if (!data) return undefined;
	const input = tokenCount(data["input_tokens"]);
	const output = tokenCount(data["output_tokens"]);
	const total = tokenCount(data["total_tokens"]);
	if (input === undefined || output === undefined || total !== input + output)
		return undefined;
	return { data, input, output, total };
}

export function imagegenUsage(
	response: unknown,
	openAIModel?: string,
): ImagegenUsage | undefined {
	const data = record(response);
	if (!data) return undefined;
	const image = tokenUsage(data["usage"]);
	// SVG authoring is a separate model invocation, not part of rendering usage.
	const svg = tokenUsage(data["svg_usage"]);
	if (!image && !svg) return undefined;
	const input = (image?.input ?? 0) + (svg?.input ?? 0);
	const output = (image?.output ?? 0) + (svg?.output ?? 0);
	const totalTokens = (image?.total ?? 0) + (svg?.total ?? 0);
	if (!Number.isSafeInteger(totalTokens)) return undefined;

	const inputDetails = record(image?.data["input_tokens_details"]);
	const outputDetails = record(image?.data["output_tokens_details"]);
	const textInput = tokenCount(inputDetails?.["text_tokens"]);
	const imageInput = tokenCount(inputDetails?.["image_tokens"]);
	const reportedImageOutput = tokenCount(outputDetails?.["image_tokens"]);
	const reasoning = tokenCount(svg?.data["reasoning_tokens"]);
	const priced =
		openAIModel === "gpt-image-2.6-flare" ||
		openAIModel === "gpt-image-2.6-sunburst";
	const imageOutput = image
		? reportedImageOutput !== undefined && reportedImageOutput <= image.output
			? reportedImageOutput
			: priced && image.data["output_tokens_details"] === undefined
				? image.output
				: undefined
		: undefined;

	// Standard direct Images API prices. No Codex/compatible-route price or SVG
	// authoring price is inferred. Unknown components are not included in the cost.
	// https://developers.openai.com/api/docs/pricing#images
	const inputCost =
		priced &&
		textInput !== undefined &&
		imageInput !== undefined &&
		textInput + imageInput === image?.input
			? (textInput * 5 + imageInput * 8) / 1_000_000
			: 0;
	const outputCost = priced ? ((imageOutput ?? 0) * 30) / 1_000_000 : 0;

	return {
		input,
		output,
		totalTokens,
		cacheRead: 0,
		cacheWrite: 0,
		...(imageOutput !== undefined ? { imageOutput } : {}),
		...(svg && reasoning !== undefined && reasoning <= svg.output
			? { reasoning }
			: {}),
		cost: {
			input: inputCost,
			output: outputCost,
			cacheRead: 0,
			cacheWrite: 0,
			total: inputCost + outputCost,
		},
	};
}
