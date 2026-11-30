import {
	compile,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
} from "@earendil-works/pi-schema";
import {
	agentCommsConfigPath,
	readOptionalJsonFile,
	writeAtomicJsonFile,
} from "./client-config.ts";
import {
	BOARD_SUMMARY_REASONING,
	resolveSummaryModel,
} from "./summary-model.ts";

const Settings = obj(
	{
		summary: union([
			nul(),
			obj(
				{
					model: str(),
					reasoning: opt(oneOf(BOARD_SUMMARY_REASONING)),
				},
				{ open: false },
			),
		]),
	},
	{ open: false },
);
export type BoardSettings = Static<typeof Settings>;
const validator = compile(Settings);

function parseSettings(value: unknown): BoardSettings {
	const result = validator.validate(value);
	if (!result.ok)
		throw new Error(
			'Expected board settings as {"summary":null} or {"summary":{"model":"PROVIDER/MODEL","reasoning":"LEVEL"}}. Reasoning is optional.',
		);
	const { summary } = result.value;
	if (summary) resolveSummaryModel(summary.model, summary.reasoning);
	return result.value;
}

export function readBoardSettings(): BoardSettings {
	const file = agentCommsConfigPath("settings.json");
	try {
		const raw = readOptionalJsonFile(file);
		return raw === undefined ? { summary: null } : parseSettings(raw);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Cannot read Comms settings at ${file}: ${message}`, {
			cause: error,
		});
	}
}

/** Validate and atomically replace the complete standalone settings document. */
export function writeBoardSettings(value: unknown): BoardSettings {
	const settings = parseSettings(value);
	writeAtomicJsonFile(agentCommsConfigPath("settings.json"), settings);
	return settings;
}
