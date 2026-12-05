import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { VoiceConfig, VoiceShortcutsConfig } from "../types.ts";
import {
	createDefaultVoiceConfig,
	DEFAULT_VOICE_SHORTCUTS,
} from "./defaults.ts";
import {
	normalizeShortcut,
	normalizeVoiceConfig,
	optionalPort,
} from "./schema.ts";

const LEGACY_GIPPITY_BASENAME = "pi-gippity-control.json";
const LEGACY_GROK_BASENAME = "grok-realtime.json";
const LEGACY_PCC_BASENAME = "pi-codex-conversion.json";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJsonRecord(filePath: string): Record<string, unknown> | undefined {
	if (!existsSync(filePath)) return undefined;
	try {
		const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
		return isRecord(parsed) ? parsed : undefined;
	} catch (error) {
		console.warn(
			`[pi-live-voice] Skipping unreadable legacy config ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
		);
		return undefined;
	}
}

function tryNormalizeShortcut(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		return normalizeShortcut(value);
	} catch {
		return undefined;
	}
}

function pickShortcut(
	primary: Record<string, unknown> | undefined,
	secondary: Record<string, unknown> | undefined,
	key: string,
	fallback: string,
): string {
	const first = primary ? tryNormalizeShortcut(primary[key]) : undefined;
	if (first !== undefined) return first;
	const second = secondary ? tryNormalizeShortcut(secondary[key]) : undefined;
	if (second !== undefined) return second;
	return fallback;
}

function resolveGrokOnlyShortcuts(
	grok: Record<string, unknown>,
): VoiceShortcutsConfig {
	const voice =
		tryNormalizeShortcut(grok["voiceShortcut"]) ??
		DEFAULT_VOICE_SHORTCUTS.voice;
	const dictation =
		tryNormalizeShortcut(grok["dictationShortcut"]) ??
		DEFAULT_VOICE_SHORTCUTS.dictation;
	const used = new Set([voice, dictation].filter(Boolean));
	const mute = used.has(DEFAULT_VOICE_SHORTCUTS.mute)
		? ""
		: DEFAULT_VOICE_SHORTCUTS.mute;
	if (mute) used.add(mute);
	const server = used.has(DEFAULT_VOICE_SHORTCUTS.server)
		? ""
		: DEFAULT_VOICE_SHORTCUTS.server;
	return {
		voice,
		dictation,
		dictationMode: "toggle",
		mute,
		server,
	};
}

function mapLegacyOpenAIVoice(
	gippityVoice: Record<string, unknown> | undefined,
	pccVoice: Record<string, unknown> | undefined,
	pccTools: Record<string, unknown> | undefined,
): Record<string, unknown> {
	const merged: Record<string, unknown> = {
		...(pccVoice ?? {}),
		...(gippityVoice ?? {}),
	};
	// Remove old per-voice shortcut fields now owned by top-level shortcuts.
	delete merged["dictationShortcut"];
	delete merged["realtimeShortcut"];
	delete merged["muteShortcut"];
	delete merged["serverShortcut"];
	delete merged["dictationShortcutMode"];

	// Preserve PCC customRustBinariesDir if configured.
	if (
		typeof pccTools?.["customRustBinariesDir"] === "string" &&
		pccTools["customRustBinariesDir"].trim()
	) {
		merged["customRustBinariesDir"] = pccTools["customRustBinariesDir"].trim();
	}

	// Backfill audioSetupCompleted = true when upgrading from an existing OpenAI voice config
	// that did not explicitly opt into false.
	if (
		(gippityVoice || pccVoice) &&
		typeof merged["audioSetupCompleted"] !== "boolean"
	) {
		merged["audioSetupCompleted"] = true;
	}

	// Preserve explicit Off semantics:
	// - PCC explicit null stays null.
	// - GipPity defaulted contextModel to off (key absent): if only GipPity existed without
	//   contextModel, keep it off (null) instead of turning summaries on unexpectedly.
	const gippityHasContext =
		gippityVoice !== undefined && Object.hasOwn(gippityVoice, "contextModel");
	const pccHasContext =
		pccVoice !== undefined && Object.hasOwn(pccVoice, "contextModel");
	if (gippityHasContext) {
		merged["contextModel"] = gippityVoice["contextModel"] ?? null;
	} else if (pccHasContext) {
		merged["contextModel"] = pccVoice["contextModel"] ?? null;
	} else if (gippityVoice !== undefined) {
		merged["contextModel"] = null;
	}

	return merged;
}

/**
 * Read-only first-run seeding when `<agentDir>/pi-live-voice.json` does not yet exist.
 * Never creates or modifies legacy files on disk.
 */
export function seedLegacyGlobalVoiceConfig(
	agentDir: string,
	preserveLegacyTaskModel = false,
): VoiceConfig {
	const gippity = readJsonRecord(join(agentDir, LEGACY_GIPPITY_BASENAME));
	const grok = readJsonRecord(join(agentDir, LEGACY_GROK_BASENAME));
	const pcc = readJsonRecord(join(agentDir, LEGACY_PCC_BASENAME));

	const gippityVoice = isRecord(gippity?.["voice"])
		? gippity["voice"]
		: undefined;
	const gippityLan = isRecord(gippity?.["lan"]) ? gippity["lan"] : undefined;
	const pccVoice = isRecord(pcc?.["voice"]) ? pcc["voice"] : undefined;
	const pccTools = isRecord(pcc?.["tools"]) ? pcc["tools"] : undefined;

	const hasOpenAI = gippity !== undefined || pccVoice !== undefined;
	const hasGrok = grok !== undefined;

	if (!hasOpenAI && !hasGrok) {
		return createDefaultVoiceConfig();
	}

	const provider = !hasOpenAI && hasGrok ? "grok" : "openai";

	const shortcuts: VoiceShortcutsConfig = hasOpenAI
		? {
				voice: pickShortcut(
					gippityVoice,
					pccVoice,
					"realtimeShortcut",
					DEFAULT_VOICE_SHORTCUTS.voice,
				),
				dictation: pickShortcut(
					gippityVoice,
					pccVoice,
					"dictationShortcut",
					DEFAULT_VOICE_SHORTCUTS.dictation,
				),
				dictationMode:
					gippityVoice?.["dictationShortcutMode"] === "toggle" ||
					(gippityVoice?.["dictationShortcutMode"] === undefined &&
						pccVoice?.["dictationShortcutMode"] === "toggle")
						? "toggle"
						: "push",
				mute: pickShortcut(
					gippityVoice,
					pccVoice,
					"muteShortcut",
					DEFAULT_VOICE_SHORTCUTS.mute,
				),
				server: pickShortcut(
					gippityVoice,
					pccVoice,
					"serverShortcut",
					DEFAULT_VOICE_SHORTCUTS.server,
				),
			}
		: resolveGrokOnlyShortcuts(grok!);

	let lan: Record<string, unknown> | undefined;
	if (gippityLan) {
		lan = { ...gippityLan };
	} else if (!hasOpenAI && grok && optionalPort(grok["port"]) !== undefined) {
		lan = { customWebApp: false, port: grok["port"] };
	}

	const openai =
		gippityVoice || pccVoice
			? mapLegacyOpenAIVoice(gippityVoice, pccVoice, pccTools)
			: undefined;

	let grokSection: Record<string, unknown> | undefined;
	if (grok) {
		grokSection = { ...grok };
		delete grokSection["voiceShortcut"];
		delete grokSection["dictationShortcut"];
		delete grokSection["port"];
	}

	const config = normalizeVoiceConfig(
		{
			provider,
			shortcuts,
			...(lan ? { lan } : {}),
			...(openai ? { openai } : {}),
			...(grokSection ? { grok: grokSection } : {}),
		},
		false,
	);
	if (!preserveLegacyTaskModel && config.openai.model === "api-live-1.1")
		config.openai.taskDelegationModel = "default";
	return config;
}

/**
 * Fallback read of `<cwd>/<projectDirName>/pi-codex-conversion.json`'s `voice`
 * section when `<cwd>/<projectDirName>/pi-live-voice.json` does not exist.
 */
export function readLegacyProjectVoiceOverride(
	cwd: string,
	projectDirName = ".pi",
): Record<string, unknown> | undefined {
	const pcc = readJsonRecord(join(cwd, projectDirName, LEGACY_PCC_BASENAME));
	if (!pcc || !isRecord(pcc["voice"])) return undefined;
	const voice: Record<string, unknown> = { ...pcc["voice"] };
	delete voice["dictationShortcut"];
	delete voice["realtimeShortcut"];
	delete voice["muteShortcut"];
	delete voice["serverShortcut"];
	delete voice["dictationShortcutMode"];
	delete voice["audioSetupCompleted"];
	delete voice["customRustBinariesDir"];
	return { openai: voice };
}
