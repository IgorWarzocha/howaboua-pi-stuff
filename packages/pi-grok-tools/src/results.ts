import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
	getAgentDir,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import { getCapabilities, hyperlink, Text } from "@earendil-works/pi-tui";

const RESULT_MESSAGE = "xai-hosted-results";
const COMPACT_SOURCES = 5;

type ImageResult = { path: string } | { error: string };

interface HostedResults {
	images: ImageResult[];
	sources: string[];
}

interface HostedTurn {
	images: Map<string, ImageResult>;
	sources: Set<string>;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sourceUrl(value: unknown): string | undefined {
	if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return;
	if (/\p{Cc}/u.test(value)) return;
	const url = URL.parse(value);
	if (url && !url.username && !url.password) return url.href;
}

function collectSource(value: unknown, sources: Set<string>): void {
	const url = sourceUrl(value);
	if (url) sources.add(url);
}

function collectAnnotation(value: unknown, sources: Set<string>): void {
	if (isObject(value) && value["type"] === "url_citation") {
		collectSource(value["url"], sources);
	}
}

function collectTextPart(value: unknown, sources: Set<string>): void {
	if (
		isObject(value) &&
		value["type"] === "output_text" &&
		Array.isArray(value["annotations"])
	) {
		for (const annotation of value["annotations"])
			collectAnnotation(annotation, sources);
	}
}

// xAI supplies raw base64 JPEG in image_generation_call.result.
async function saveImage(result: unknown): Promise<ImageResult> {
	if (
		typeof result !== "string" ||
		result.length % 4 !== 0 ||
		!/^[A-Za-z0-9+/]+={0,2}$/.test(result)
	)
		return { error: "Grok returned invalid image data." };
	const bytes = Buffer.from(result, "base64");
	if (
		bytes.length < 5 ||
		bytes[0] !== 0xff ||
		bytes[1] !== 0xd8 ||
		bytes[2] !== 0xff ||
		bytes.at(-2) !== 0xff ||
		bytes.at(-1) !== 0xd9
	)
		return { error: "Grok did not return a JPEG image." };
	const directory = join(getAgentDir(), "xai-hosted-images");
	const path = join(directory, `${randomUUID()}.jpg`);
	try {
		await mkdir(directory, { recursive: true, mode: 0o700 });
		await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
		return { path };
	} catch {
		return {
			error: "Could not save the Grok image to the Pi image directory.",
		};
	}
}

async function collectItem(value: unknown, turn: HostedTurn): Promise<void> {
	if (!isObject(value)) return;
	if (value["type"] === "message" && Array.isArray(value["content"])) {
		for (const part of value["content"]) collectTextPart(part, turn.sources);
	}
	if (
		value["type"] !== "image_generation_call" ||
		value["status"] !== "completed"
	)
		return;
	const id = value["id"];
	if (typeof id !== "string" || !id || turn.images.has(id)) return;
	turn.images.set(id, await saveImage(value["result"]));
}

async function collectStreamEvent(
	data: Record<string, unknown>,
	turn: HostedTurn,
): Promise<void> {
	switch (data["type"]) {
		case "response.output_text.annotation.added":
			collectAnnotation(data["annotation"], turn.sources);
			break;
		case "response.content_part.done":
			collectTextPart(data["part"], turn.sources);
			break;
		case "response.output_item.done":
			await collectItem(data["item"], turn);
			break;
		case "response.completed":
		case "response.incomplete": {
			const response = data["response"];
			if (!isObject(response)) break;
			if (Array.isArray(response["output"])) {
				for (const item of response["output"]) await collectItem(item, turn);
			}
			if (Array.isArray(response["citations"])) {
				for (const url of response["citations"])
					collectSource(url, turn.sources);
			}
			break;
		}
	}
}

function linked(label: string, url: string): string {
	return getCapabilities().hyperlinks ? hyperlink(label, url) : label;
}

function registerResultsRenderer(pi: ExtensionAPI): void {
	pi.registerMessageRenderer<HostedResults>(
		RESULT_MESSAGE,
		({ details }, { expanded }, theme) => {
			if (!details) return;
			const lines: string[] = [];
			for (const image of details.images) {
				if ("error" in image) {
					lines.push(theme.fg("warning", image.error));
				} else if (isAbsolute(image.path)) {
					const label = image.path.replace(/\p{Cc}/gu, "�");
					lines.push(
						`${theme.fg("accent", "Grok image")} · ${linked(label, pathToFileURL(image.path).href)}`,
					);
				}
			}
			if (details.sources.length) {
				lines.push(
					theme.fg("accent", `Grok sources (${details.sources.length})`),
				);
				const visible = expanded
					? details.sources
					: details.sources.slice(0, COMPACT_SOURCES);
				for (const source of visible) {
					const url = sourceUrl(source);
					if (url) lines.push(`  ${linked(url, url)}`);
				}
			}
			return lines.length ? new Text(lines.join("\n"), 1, 0) : undefined;
		},
	);
}

function resultsText({ images, sources }: HostedResults): string {
	return [
		"Grok hosted results:",
		...images.map((image) =>
			"path" in image
				? `Saved image: ${JSON.stringify(image.path)}`
				: image.error,
		),
		...sources.map((url) => `Source URL: ${url}`),
	].join("\n");
}

export function registerHostedResults(pi: ExtensionAPI): void {
	registerResultsRenderer(pi);
	let turn: HostedTurn | undefined;
	pi.on("turn_start", () => {
		turn = { images: new Map(), sources: new Set() };
	});
	pi.on("provider_stream_event", async (event, ctx) => {
		const model = ctx.model;
		if (
			!turn ||
			event.provider !== "xai" ||
			event.api !== "openai-responses" ||
			model?.provider !== event.provider ||
			model.api !== event.api ||
			model.id !== event.model ||
			!ctx.modelRegistry.isUsingOAuth(model) ||
			!isObject(event.data)
		)
			return;
		await collectStreamEvent(event.data, turn);
	});
	pi.on("turn_end", ({ entries }) => {
		const result = turn;
		turn = undefined;
		if (!result || (!result.images.size && !result.sources.size)) return;
		const details: HostedResults = {
			images: [...result.images.values()],
			sources: [...result.sources],
		};
		return {
			entries: [
				...entries,
				{
					type: "custom_message",
					customType: RESULT_MESSAGE,
					content: resultsText(details),
					display: true,
					details,
				},
			],
		};
	});
}
