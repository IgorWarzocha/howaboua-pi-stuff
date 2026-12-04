import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerHostedResults } from "./results.ts";

const declarations = [
	{ type: "web_search", enable_image_understanding: true },
	{
		type: "x_search",
		enable_image_understanding: true,
		enable_video_understanding: true,
	},
	{ type: "image_generation", action: "generate" },
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default function xaiHosted(pi: ExtensionAPI) {
	let enabled = false;
	pi.on("session_start", () => {
		enabled = false;
	});
	pi.registerCommand("xai-tools", {
		description: "Turn Grok hosted tools on or off for this session",
		handler: async (args, ctx) => {
			const input = args.trim();
			if (input === "on" || input === "off") enabled = input === "on";
			else if (input) {
				ctx.ui.notify("Usage: /xai-tools on|off", "warning");
				return;
			}
			ctx.ui.notify("Grok hosted tools: " + (enabled ? "on" : "off"), "info");
		},
	});
	pi.on("before_provider_request", ({ payload }, ctx) => {
		const model = ctx.model;
		if (
			!enabled ||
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
		for (const tool of declarations) {
			const index = tools.findIndex(
				(item) => isObject(item) && item["type"] === tool.type,
			);
			if (index === -1) tools.push(tool);
			else {
				const prior = tools[index];
				// Respect existing domain/account restrictions and generation policy.
				if (tool.type !== "image_generation" && isObject(prior))
					tools[index] = { ...prior, ...tool };
			}
		}
		return { ...payload, tools };
	});
	registerHostedResults(pi);
}
