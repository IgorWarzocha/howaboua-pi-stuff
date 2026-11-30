import type {
	resizeImage as piResizeImage,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { resolveCodexToolProvider } from "@howaboua/pi-codex-wire/tool-route";
import { buildSSEHeaders, osInfoReady } from "@howaboua/pi-codex-wire/headers";
import { parseSSE } from "@howaboua/pi-codex-wire/sse";
import {
	applyResponsesLiteRequest,
	prepareResponsesLiteRequestImages,
} from "@howaboua/pi-codex-wire/lite";
import type { ViewImageContent } from "./output.ts";

const IMAGE_DESCRIPTION_MODEL = "gpt-6-luna";
const IMAGE_DESCRIPTION_PROMPT =
	"Describe this image in detail. Output only the image description, no other commentary";
function extractOutputText(value: unknown): string | undefined {
	if (!value || typeof value !== "object") return undefined;
	const record = value as Record<string, unknown>;
	const outputText = record["output_text"];
	if (typeof outputText === "string" && outputText.trim()) return outputText;
	const output = record["output"];
	if (!Array.isArray(output)) return undefined;
	const parts: string[] = [];
	for (const item of output) {
		if (!item || typeof item !== "object") continue;
		const content = (item as Record<string, unknown>)["content"];
		if (!Array.isArray(content)) continue;
		for (const block of content) {
			if (!block || typeof block !== "object") continue;
			const text = (block as Record<string, unknown>)["text"];
			if (typeof text === "string") parts.push(text);
		}
	}
	const text = parts.join("").trim();
	return text || undefined;
}

export async function describeLegacyCodexImage(
	ctx: ExtensionContext,
	image: ViewImageContent,
	resizeImage: typeof piResizeImage,
	signal: AbortSignal | undefined,
): Promise<string> {
	const provider = await resolveCodexToolProvider(ctx);
	await osInfoReady;
	const headers = buildSSEHeaders(
		undefined,
		undefined,
		provider.accountId,
		provider.token,
		undefined,
		true,
		{ model: IMAGE_DESCRIPTION_MODEL },
	);
	const response = await fetch(provider.responsesUrl, {
		method: "POST",
		headers,
		signal: signal ?? null,
		body: JSON.stringify(
			await prepareResponsesLiteRequestImages(
				applyResponsesLiteRequest({
					model: IMAGE_DESCRIPTION_MODEL,
					store: false,
					stream: true,
					instructions: IMAGE_DESCRIPTION_PROMPT,
					text: { verbosity: "low" },
					reasoning: { effort: "low", summary: "auto" },
					input: [
						{
							role: "user",
							content: [
								{ type: "input_text", text: "Describe the image" },
								{
									type: "input_image",
									image_url: `data:${image.mimeType};base64,${image.data}`,
									detail: image.detail,
								},
							],
						},
					],
				}),
				resizeImage,
			),
		),
	});
	if (!response.ok)
		throw new Error(
			`view_image description failed: HTTP ${response.status} ${await response.text()}`,
		);
	let text = "";
	for await (const event of parseSSE<Record<string, unknown>>(
		response,
		signal,
	)) {
		if (
			event["type"] === "response.output_text.delta" &&
			typeof event["delta"] === "string"
		)
			text += event["delta"];
		if (
			event["type"] === "response.output_text.done" &&
			!text.trim() &&
			typeof event["text"] === "string"
		)
			text = event["text"];
		if (event["type"] === "response.completed" && !text.trim())
			text = extractOutputText(event["response"]) ?? "";
	}
	const trimmed = text.trim();
	if (!trimmed) throw new Error("view_image description returned no text");
	return trimmed;
}
