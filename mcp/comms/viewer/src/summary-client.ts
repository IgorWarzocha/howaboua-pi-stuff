import type { BoardSettings } from "@howaboua/agent-comms-core/settings";
import type { BoardServerClient } from "./servers.ts";

export type BoardSummaryReasoning = NonNullable<
	NonNullable<BoardSettings["summary"]>["reasoning"]
>;

export interface SummaryModel {
	ref: string;
	name: string;
	reasoning: BoardSummaryReasoning[];
}

const reasoningLevels = {
	off: true,
	minimal: true,
	low: true,
	medium: true,
	high: true,
	xhigh: true,
	max: true,
} satisfies Record<BoardSummaryReasoning, true>;

function isReasoning(value: unknown): value is BoardSummaryReasoning {
	return typeof value === "string" && Object.hasOwn(reasoningLevels, value);
}

function parseSettings(value: unknown): BoardSettings {
	if (
		!value ||
		typeof value !== "object" ||
		!("summary" in value) ||
		Object.keys(value).some((key) => key !== "summary")
	)
		throw new Error("Expected Board settings.");
	const { summary } = value;
	if (summary === null) return { summary: null };
	if (
		!summary ||
		typeof summary !== "object" ||
		!("model" in summary) ||
		typeof summary.model !== "string" ||
		!/^([^/\s]+)\/([^\s]+)$/.test(summary.model) ||
		Object.keys(summary).some((key) => key !== "model" && key !== "reasoning")
	)
		throw new Error("Expected Board summary settings.");
	const { model } = summary;
	if (!("reasoning" in summary)) return { summary: { model } };
	if (!isReasoning(summary.reasoning))
		throw new Error("Expected a reasoning level.");
	return { summary: { model, reasoning: summary.reasoning } };
}

export async function readBoardSettings(
	client: BoardServerClient,
	signal: AbortSignal,
): Promise<BoardSettings> {
	return parseSettings(await client.readSettings(signal));
}

export async function writeBoardSettings(
	client: BoardServerClient,
	settings: BoardSettings,
	signal: AbortSignal,
): Promise<BoardSettings> {
	return parseSettings(await client.writeSettings(settings, signal));
}

function parseModel(entry: unknown): SummaryModel {
	if (
		!entry ||
		typeof entry !== "object" ||
		!("provider" in entry) ||
		typeof entry.provider !== "string" ||
		!entry.provider ||
		!("model" in entry) ||
		typeof entry.model !== "string" ||
		!entry.model ||
		!("reasoning_levels" in entry) ||
		!Array.isArray(entry.reasoning_levels) ||
		!entry.reasoning_levels.every(isReasoning)
	)
		throw new Error(
			"Expected provider, model ID and supported reasoning levels.",
		);
	const ref = `${entry.provider}/${entry.model}`;
	const name =
		"name" in entry && typeof entry.name === "string" ? entry.name : ref;
	return { ref, name, reasoning: entry.reasoning_levels };
}

export async function loadAuthenticatedModels(
	client: BoardServerClient,
	signal: AbortSignal,
): Promise<SummaryModel[]> {
	const value = await client.models(signal);
	const models = value.models
		.map(parseModel)
		.sort((a, b) => a.ref.localeCompare(b.ref));
	if (!models.length)
		throw new Error(
			"No authenticated summary models on the Board server. Sign in to a provider on the server host, then try again.",
		);
	return models;
}
