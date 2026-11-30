import type { Api, Model } from "@earendil-works/pi-ai";
import {
	resizeImage,
	type ExtensionAPI,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type {
	CodexConversionConfig,
	ImageDescriptionModel,
} from "../../adapter/activation/config.ts";
import { supportsViewImageInputs } from "../../adapter/tool-support.ts";
import type { ViewImageContent } from "./output.ts";

export type DescribeImage = (
	image: ViewImageContent,
	ctx: ExtensionContext,
	signal?: AbortSignal,
) => Promise<string>;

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
): Promise<string> {
	const destination = `${selection.provider}/${selection.model}`;
	const model = ctx.modelRegistry.find(selection.provider, selection.model);
	if (!isImageDescriptionModel(model))
		throw new Error(
			`Image description model ${destination} is unavailable or cannot take images. Choose a vision model in toolkit settings.`,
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
	if (response.stopReason === "aborted")
		throw new Error("Image description cancelled");
	if (response.stopReason !== "stop")
		throw new Error(
			`Image description failed on ${destination}. Check the model and its credentials.`,
		);
	const description = response.content
		.filter((block) => block.type === "text")
		.map((block) => block.text)
		.join("\n")
		.trim();
	if (!description)
		throw new Error(`Image description returned no text from ${destination}`);
	return description;
}

export function createImageDescription(
	pi: Pick<ExtensionAPI, "getSettings">,
	config: CodexConversionConfig["tools"],
): DescribeImage | undefined {
	if (!config.viewImageFallback) return undefined;
	return async (image, ctx, signal) => {
		if (pi.getSettings().images?.blockImages)
			throw new Error("Image reading is disabled in Pi settings");
		signal?.throwIfAborted();
		const model = config.imageDescriptionModel;
		if (model === null)
			throw new Error(
				"Image description model is invalid. Choose a vision model in toolkit settings.",
			);
		if (model) return describeWithSelectedModel(model, image, ctx, signal);
		const { describeLegacyCodexImage } =
			await import("./legacy-codex-description.ts");
		return describeLegacyCodexImage(ctx, image, resizeImage, signal);
	};
}
