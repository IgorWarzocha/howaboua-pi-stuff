import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerHostedResults } from "./results.ts";

const capabilities = ["web", "video", "image"] as const;
type Capability = (typeof capabilities)[number];

const declarations = {
	web: { type: "web_search", enable_image_understanding: true },
	video: {
		type: "x_search",
		enable_image_understanding: true,
		enable_video_understanding: true,
	},
	image: { type: "image_generation", action: "generate" },
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default function xaiHosted(pi: ExtensionAPI) {
	// xAI has no standalone video-understanding declaration. Don't offer X search
	// until the user opts into the video capability.
	const defaults: readonly Capability[] = ["web", "image"];
	let selected = defaults;
	pi.on("session_start", () => {
		selected = defaults;
	});
	pi.registerCommand("xai-tools", {
		description:
			"Select native Grok tools: web, video (X search), image, or off",
		handler: async (args, ctx) => {
			const input = args.trim();
			if (input === "off") selected = [];
			else if (input) {
				const words = input.split(/\s+/);
				const next = capabilities.filter((name) => words.includes(name));
				if (next.length !== new Set(words).size) {
					ctx.ui.notify(
						"Usage: /xai-tools [web] [video] [image], or /xai-tools off",
						"warning",
					);
					return;
				}
				selected = next;
			}
			ctx.ui.notify(
				"Grok hosted tools: " + (selected.join(", ") || "off"),
				"info",
			);
		},
	});
	pi.on("before_provider_request", ({ payload }, ctx) => {
		const model = ctx.model;
		if (
			!selected.length ||
			model?.provider !== "xai" ||
			model.api !== "openai-responses" ||
			!ctx.modelRegistry.isUsingOAuth(model) ||
			!isObject(payload) ||
			payload["model"] !== model.id ||
			payload["tool_choice"] === "none"
		)
			return;
		const existing = payload["tools"];
		if (existing !== undefined && !Array.isArray(existing)) return;
		const tools: unknown[] = [...(existing ?? [])];
		for (const capability of selected) {
			const tool = declarations[capability];
			const index = tools.findIndex(
				(item) => isObject(item) && item["type"] === tool.type,
			);
			if (index === -1) tools.push(tool);
			else {
				const prior = tools[index];
				// Respect existing domain/account restrictions and generation policy.
				if (capability !== "image" && isObject(prior))
					tools[index] = { ...prior, ...tool };
			}
		}
		return { ...payload, tools };
	});
	registerHostedResults(pi);
}
