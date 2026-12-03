import type { Api, Model, Usage } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type {
	CodexConversionConfig,
	ImageDescriptionModel,
} from "../../adapter/activation/config.ts";
import { supportsViewImageInputs } from "../../adapter/tool-support.ts";
import type { ViewImageContent } from "./output.ts";

type ImageDescriptionResult =
	| { description: string; usage: Usage }
	| { error: string; usage: Usage };

export type DescribeImage = (
	image: ViewImageContent,
	ctx: ExtensionContext,
	signal?: AbortSignal,
) => Promise<ImageDescriptionResult>;

export function isImageDescriptionModel(
	model: Model<Api> | undefined,
): model is Model<Api> {
	// Pi virtual models can choose another provider at request time.
	return model?.api !== "pi-virtual" && supportsViewImageInputs(model);
}

async function describeWithSelectedModel(
	selection: ImageDescriptionModel,
	image: ViewImageContent,
	ctx: ExtensionContext,
	signal: AbortSignal | undefined,
): Promise<ImageDescriptionResult> {
	const destination = `${selection.provider}/${selection.model}`;
	const model = ctx.modelRegistry.find(selection.provider, selection.model);
	if (!isImageDescriptionModel(model))
		throw new Error(
			`Image description model ${destination} is unavailable or cannot take images. Ask the user to configure a vision model.`,
		);
	const response = await ctx.modelRegistry
		.streamSimple(
			model,
			{
				systemPrompt:
					"Describe this image in detail. Output only the image description, no other commentary.",
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: "Describe the image" },
							{ type: "image", data: image.data, mimeType: image.mimeType },
						],
						timestamp: Date.now(),
					},
				],
			},
			{
				...(signal ? { signal } : {}),
				cacheRetention: "none",
				disableContinuation: true,
			},
		)
		.result();
	const { usage } = response;
	if (response.stopReason === "aborted")
		return { error: "Image description cancelled", usage };
	if (response.stopReason !== "stop")
		return {
			error: `Image description failed on ${destination}. Check the model and its credentials.`,
			usage,
		};
	const description = response.content
		.filter((block) => block.type === "text")
		.map((block) => block.text)
		.join("\n")
		.trim();
	return description
		? { description, usage }
		: {
				error: `Image description returned no text from ${destination}`,
				usage,
			};
}

export function createImageDescription(
	pi: Pick<ExtensionAPI, "getSettings">,
	config: CodexConversionConfig["tools"],
): DescribeImage | undefined {
	if (!config.viewImageFallback) return undefined;
	return async (image, ctx, signal) => {
		if (pi.getSettings().images?.blockImages)
			throw new Error("Image reading is disabled by user settings.");
		signal?.throwIfAborted();
		const model = config.imageDescriptionModel;
		if (model === null)
			throw new Error(
				"Image description model is invalid. Ask the user to configure a vision model.",
			);
		if (!model)
			throw new Error(
				"No image description model is configured. Ask the user to select a vision model.",
			);
		return describeWithSelectedModel(model, image, ctx, signal);
	};
}
