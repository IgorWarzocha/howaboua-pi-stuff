import {
	GEMINI_VOICES,
	type GeminiVoiceSection,
	GROK_CONTEXT_REASONING_LEVELS,
	type GrokContextReasoning,
	type GrokVoiceSection,
	OPENAI_CONTEXT_REASONING_LEVELS,
	OPENAI_REALTIME_VOICES,
	OPENAI_V3_VOICES,
	OPENAI_VOICE_MODELS,
	type OpenAIContextModelSetting,
	type OpenAIContextReasoning,
	type OpenAIRealtimeVoice,
	type OpenAIV3Voice,
	type OpenAIVoiceModel,
	type OpenAIVoiceSection,
	VOICE_PROVIDERS,
	type VoiceConfig,
	type VoiceLanSection,
	type VoiceProviderId,
	type VoiceShortcutsConfig,
} from "../types.ts";
import {
	createDefaultVoiceConfig,
	DEFAULT_GEMINI_VOICE_SECTION,
	DEFAULT_GROK_VOICE_SECTION,
	DEFAULT_OPENAI_VOICE_SECTION,
	DEFAULT_VOICE_CONTEXT_REASONING,
	DEFAULT_VOICE_LAN_SECTION,
	DEFAULT_VOICE_SHORTCUTS,
} from "./defaults.ts";

const SHORTCUT_MODIFIERS = ["ctrl", "shift", "alt", "super"] as const;
const SHORTCUT_SPECIAL_KEYS = [
	"escape",
	"esc",
	"enter",
	"return",
	"tab",
	"space",
	"backspace",
	"delete",
	"insert",
	"clear",
	"home",
	"end",
	"pageUp",
	"pageDown",
	"up",
	"down",
	"left",
	"right",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalBoundedString(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed && Buffer.byteLength(trimmed) <= 512 ? trimmed : undefined;
}

function nonEmptyString(value: unknown, fallback: string): string {
	return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function optionalPort(value: unknown): number | undefined {
	return typeof value === "number" &&
		Number.isInteger(value) &&
		value >= 1 &&
		value <= 65_535
		? value
		: undefined;
}

export function normalizeVoiceProvider(
	value: unknown,
): VoiceProviderId | undefined {
	return VOICE_PROVIDERS.find((provider) => provider === value);
}

// Invalid explicit selections stay invalid instead of silently switching accounts to openai.
export function normalizeVoiceApiProvider(value: unknown): string | undefined {
	return typeof value === "string" &&
		value.trim() === value &&
		value.length > 0 &&
		Buffer.byteLength(value) <= 512 &&
		// oxlint-disable-next-line no-control-regex -- Intentionally rejects control characters at the config boundary.
		!/[\u0000-\u001f\u007f]/u.test(value)
		? value
		: undefined;
}

function normalizeOpenAIVoiceModel(
	value: unknown,
): OpenAIVoiceModel | undefined {
	return OPENAI_VOICE_MODELS.find((model) => model === value);
}

function normalizeOpenAIRealtimeVoice(
	value: unknown,
): OpenAIRealtimeVoice | undefined {
	return OPENAI_REALTIME_VOICES.find((voice) => voice === value);
}

export function normalizeOpenAIV3Voice(
	value: unknown,
): OpenAIV3Voice | undefined {
	return OPENAI_V3_VOICES.find((voice) => voice === value);
}

export function normalizeOpenAIContextReasoning(
	value: unknown,
	fallback: OpenAIContextReasoning = DEFAULT_VOICE_CONTEXT_REASONING,
): OpenAIContextReasoning {
	return typeof value === "string" &&
		(OPENAI_CONTEXT_REASONING_LEVELS as readonly string[]).includes(value)
		? (value as OpenAIContextReasoning)
		: fallback;
}

export function normalizeShortcut(value: string): string {
	const shortcut = value.trim();
	if (!shortcut) return "";
	const parts = shortcut.split("+");
	let key = parts.pop() ?? "";
	if (key === "" && parts.at(-1) === "") {
		parts.pop();
		key = "+";
	}
	if (
		parts.some(
			(part) => !(SHORTCUT_MODIFIERS as readonly string[]).includes(part),
		) ||
		new Set(parts).size !== parts.length ||
		!(
			/^[a-z0-9`\-=[\]\\;',./!@#$%^&*()_+|~{}:"<>?]$/.test(key) ||
			(SHORTCUT_SPECIAL_KEYS as readonly string[]).includes(key) ||
			/^f([1-9]|1[0-2])$/.test(key)
		)
	) {
		throw new Error(
			"Use a Pi shortcut such as ctrl+alt+space, or empty to disable",
		);
	}
	return [
		...SHORTCUT_MODIFIERS.filter((modifier) => parts.includes(modifier)),
		key === "esc" ? "escape" : key === "return" ? "enter" : key,
	].join("+");
}

function normalizeShortcutPermissive(value: unknown, fallback: string): string {
	if (typeof value !== "string") return fallback;
	try {
		return normalizeShortcut(value);
	} catch {
		return fallback;
	}
}

export function validateShortcuts(shortcuts: VoiceShortcutsConfig): void {
	const seen = new Map<string, string>();
	for (const [label, key] of [
		["Voice", shortcuts.voice],
		["Dictation", shortcuts.dictation],
		["Mute", shortcuts.mute],
		["Server", shortcuts.server],
	] as const) {
		if (!key) continue;
		const normalized = normalizeShortcut(key);
		const conflict = seen.get(normalized);
		if (conflict) {
			throw new Error(`${conflict} and ${label} shortcuts must differ`);
		}
		seen.set(normalized, label);
	}
}

function normalizeVoiceShortcuts(
	value: unknown,
	base: VoiceShortcutsConfig = DEFAULT_VOICE_SHORTCUTS,
	strict = false,
): VoiceShortcutsConfig {
	if (!isRecord(value)) {
		if (strict) throw new Error("Invalid shortcuts configuration");
		return { ...base };
	}
	const readShortcut = (
		key: keyof Omit<VoiceShortcutsConfig, "dictationMode">,
	) => {
		const raw = value[key];
		if (raw === undefined) return base[key];
		if (strict) {
			if (typeof raw !== "string")
				throw new Error(`${key} shortcut must be a string or empty to disable`);
			return normalizeShortcut(raw);
		}
		return normalizeShortcutPermissive(raw, base[key]);
	};
	let dictationMode = base.dictationMode;
	if (value["dictationMode"] !== undefined) {
		if (
			value["dictationMode"] === "push" ||
			value["dictationMode"] === "toggle"
		) {
			dictationMode = value["dictationMode"];
		} else if (strict) {
			throw new Error("dictationMode must be push or toggle");
		}
	}
	const result: VoiceShortcutsConfig = {
		voice: readShortcut("voice"),
		dictation: readShortcut("dictation"),
		dictationMode,
		mute: readShortcut("mute"),
		server: readShortcut("server"),
	};
	if (strict) validateShortcuts(result);
	return result;
}

function normalizeVoiceLanSection(
	value: unknown,
	base: VoiceLanSection = DEFAULT_VOICE_LAN_SECTION,
	strict = false,
): VoiceLanSection {
	if (!isRecord(value)) {
		if (strict) throw new Error("Invalid LAN voice settings");
		return { ...base };
	}
	const hasPath = Object.hasOwn(value, "customWebAppPath");
	const customWebAppPath = hasPath
		? optionalBoundedString(value["customWebAppPath"])
		: base.customWebAppPath;
	let port = base.port;
	if (Object.hasOwn(value, "port")) {
		if (value["port"] === undefined || value["port"] === null) {
			port = undefined;
		} else {
			const parsed = optionalPort(value["port"]);
			if (parsed !== undefined) port = parsed;
			else if (strict)
				throw new Error("Port must be an integer from 1 to 65535");
		}
	}
	let customWebApp = base.customWebApp;
	if (value["customWebApp"] !== undefined) {
		if (typeof value["customWebApp"] === "boolean") {
			customWebApp = value["customWebApp"];
		} else if (strict) {
			throw new Error("customWebApp must be a boolean");
		}
	}
	return {
		customWebApp,
		...(customWebAppPath ? { customWebAppPath } : {}),
		...(port !== undefined ? { port } : {}),
	};
}

function normalizeOpenAIContextModel(
	value: unknown,
	fallback: OpenAIContextModelSetting,
): OpenAIContextModelSetting {
	if (value === null || value === "off") return null;
	if (value === "current") return "current";
	if (!isRecord(value)) return fallback;
	const provider = optionalBoundedString(value["provider"]);
	const modelId = optionalBoundedString(value["modelId"]);
	return provider && modelId ? { provider, modelId } : fallback;
}

function normalizeOpenAIVoiceSection(
	value: unknown,
	base: OpenAIVoiceSection = DEFAULT_OPENAI_VOICE_SECTION,
): OpenAIVoiceSection {
	if (!isRecord(value)) return structuredClone(base);
	const inputDevice = Object.hasOwn(value, "inputDevice")
		? optionalBoundedString(value["inputDevice"])
		: base.inputDevice;
	const outputDevice = Object.hasOwn(value, "outputDevice")
		? optionalBoundedString(value["outputDevice"])
		: base.outputDevice;
	const customRustBinariesDir = Object.hasOwn(value, "customRustBinariesDir")
		? optionalBoundedString(value["customRustBinariesDir"])
		: base.customRustBinariesDir;
	const hasExplicitContextModel =
		Object.hasOwn(value, "contextModel") && value["contextModel"] !== undefined;
	const contextModel: OpenAIContextModelSetting = hasExplicitContextModel
		? normalizeOpenAIContextModel(value["contextModel"], base.contextModel)
		: base.contextModel;
	const rawRefresh =
		typeof value["refreshRealtimeAfterCompaction"] === "boolean"
			? value["refreshRealtimeAfterCompaction"]
			: base.refreshRealtimeAfterCompaction;
	const refreshRealtimeAfterCompaction =
		contextModel !== null ? rawRefresh : false;
	return {
		model: normalizeOpenAIVoiceModel(value["model"]) ?? base.model,
		apiProvider:
			value["apiProvider"] === undefined
				? base.apiProvider
				: (normalizeVoiceApiProvider(value["apiProvider"]) ?? ""),
		realtimeVoice:
			normalizeOpenAIRealtimeVoice(value["realtimeVoice"]) ??
			base.realtimeVoice,
		realtimeAlternateVoice:
			normalizeOpenAIRealtimeVoice(value["realtimeAlternateVoice"]) ??
			base.realtimeAlternateVoice,
		webSearch:
			typeof value["webSearch"] === "boolean"
				? value["webSearch"]
				: base.webSearch,
		v3Voice: normalizeOpenAIV3Voice(value["v3Voice"]) ?? base.v3Voice,
		v3AlternateVoice:
			normalizeOpenAIV3Voice(value["v3AlternateVoice"]) ??
			base.v3AlternateVoice,
		autoResumeRealtime:
			typeof value["autoResumeRealtime"] === "boolean"
				? value["autoResumeRealtime"]
				: base.autoResumeRealtime,
		refreshRealtimeAfterCompaction,
		audioSetupCompleted:
			typeof value["audioSetupCompleted"] === "boolean"
				? value["audioSetupCompleted"]
				: base.audioSetupCompleted,
		delegationAcknowledgements:
			typeof value["delegationAcknowledgements"] === "boolean"
				? value["delegationAcknowledgements"]
				: base.delegationAcknowledgements,
		forwardReasoningSummaries:
			typeof value["forwardReasoningSummaries"] === "boolean"
				? value["forwardReasoningSummaries"]
				: base.forwardReasoningSummaries,
		contextModel,
		contextReasoning: normalizeOpenAIContextReasoning(
			value["contextReasoning"],
			base.contextReasoning,
		),
		taskDelegationModel: nonEmptyString(
			value["taskDelegationModel"],
			base.taskDelegationModel,
		),
		taskDelegationReasoning: normalizeOpenAIContextReasoning(
			value["taskDelegationReasoning"],
			base.taskDelegationReasoning,
		),
		...(inputDevice ? { inputDevice } : {}),
		...(outputDevice ? { outputDevice } : {}),
		...(customRustBinariesDir ? { customRustBinariesDir } : {}),
	};
}

export function normalizeGrokVoiceSection(
	value: unknown,
	base: GrokVoiceSection = DEFAULT_GROK_VOICE_SECTION,
	strict = false,
): GrokVoiceSection {
	if (!isRecord(value)) {
		if (strict) throw new Error("Invalid Grok voice settings");
		return { ...base };
	}
	const result: GrokVoiceSection = { ...base };
	for (const [key, supplied] of Object.entries(value)) {
		switch (key) {
			case "webSearch":
			case "autoResume":
				if (typeof supplied === "boolean") result[key] = supplied;
				else if (strict) throw new Error(`${key} must be a boolean`);
				break;
			case "microphone":
			case "speaker":
				if (typeof supplied === "string" && !supplied.includes("\0")) {
					result[key] = supplied.trim();
				} else if (strict) {
					throw new Error(
						`${key} must be a device name or empty for system default`,
					);
				}
				break;
			case "contextModel": {
				if (typeof supplied !== "string") {
					if (strict) {
						throw new Error(
							"Context model must be current, off, or provider/modelId",
						);
					}
					break;
				}
				const model = supplied.trim();
				const slash = model.indexOf("/");
				if (
					model !== "current" &&
					model !== "off" &&
					(slash <= 0 ||
						!model.slice(0, slash).trim() ||
						!model.slice(slash + 1).trim())
				) {
					if (strict) {
						throw new Error(
							"Context model must be current, off, or provider/modelId",
						);
					}
					break;
				}
				result.contextModel = model;
				break;
			}
			case "contextReasoning":
				if (
					typeof supplied === "string" &&
					(GROK_CONTEXT_REASONING_LEVELS as readonly string[]).includes(
						supplied,
					)
				) {
					result.contextReasoning = supplied as GrokContextReasoning;
				} else if (strict) {
					throw new Error(
						"Context reasoning must be off, minimal, low, medium, high, or xhigh",
					);
				}
				break;
			case "access":
				if (supplied === "oauth" || supplied === "api_key") {
					result.access = supplied;
				} else if (strict) {
					throw new Error("Access must be oauth or api_key");
				}
				break;
			case "reasoning":
				if (supplied === "high" || supplied === "none") {
					result.reasoning = supplied;
				} else if (strict) {
					throw new Error("Reasoning must be high or none");
				}
				break;
			case "voice":
			case "alternateVoice":
			case "model":
				if (typeof supplied === "string" && supplied.trim()) {
					result[key] = supplied.trim();
				} else if (strict) {
					throw new Error(`${key} must be a nonempty ID`);
				}
				break;
			case "speed":
				if (
					typeof supplied === "number" &&
					Number.isFinite(supplied) &&
					supplied > 0
				) {
					result.speed = supplied;
				} else if (strict) {
					throw new Error("Speed must be a positive finite number");
				}
				break;
			case "silenceSeconds":
				if (
					typeof supplied === "number" &&
					Number.isFinite(supplied * 1_000) &&
					supplied >= 0
				) {
					result.silenceSeconds = supplied;
				} else if (strict) {
					throw new Error(
						"Follow-up silence must be a nonnegative duration in seconds; 0 turns it off",
					);
				}
				break;
			case "language":
				if (typeof supplied === "string" && supplied.trim()) {
					result.language = supplied.trim();
				} else if (strict) {
					throw new Error("Language must be auto or a nonempty language tag");
				}
				break;
			default:
				if (strict) throw new Error(`Unknown Grok voice setting: ${key}`);
				break;
		}
	}
	return result;
}

export function normalizeGeminiVoiceSection(
	value: unknown,
	base: GeminiVoiceSection = DEFAULT_GEMINI_VOICE_SECTION,
	strict = false,
): GeminiVoiceSection {
	if (!isRecord(value)) {
		if (strict) throw new Error("Invalid Gemini voice settings");
		return { ...base };
	}
	const result = { ...base };
	for (const [key, supplied] of Object.entries(value)) {
		if (key === "voice") {
			const voice = GEMINI_VOICES.find((voice) => voice === supplied);
			if (voice) result.voice = voice;
			else if (strict) throw new Error("Choose a listed Gemini voice");
		} else if (key === "contextModel") {
			if (supplied === "current" || supplied === "off")
				result.contextModel = supplied;
			else if (strict)
				throw new Error("Gemini context model must be current or off");
		} else if (strict) {
			throw new Error(`Unknown Gemini voice setting: ${key}`);
		}
	}
	return result;
}

export function normalizeVoiceConfig(
	value: unknown,
	strict = false,
): VoiceConfig {
	if (!isRecord(value)) {
		if (strict) throw new Error("Expected a JSON object");
		return createDefaultVoiceConfig();
	}
	const provider = normalizeVoiceProvider(value["provider"]);
	if (strict && value["provider"] !== undefined && !provider) {
		throw new Error("Voice provider must be openai, grok, or gemini");
	}
	// Back-compat: if a pre-consolidation pi-voice.json stored lan under openai.lan or grok.port.
	const rawOpenai = isRecord(value["openai"]) ? value["openai"] : undefined;
	const rawGrok = isRecord(value["grok"]) ? value["grok"] : undefined;
	const legacyLan =
		value["lan"] !== undefined
			? value["lan"]
			: isRecord(rawOpenai?.["lan"])
				? rawOpenai["lan"]
				: rawGrok && optionalPort(rawGrok["port"]) !== undefined
					? { port: rawGrok["port"] }
					: undefined;
	return {
		provider: provider ?? "openai",
		shortcuts:
			value["shortcuts"] !== undefined
				? normalizeVoiceShortcuts(
						value["shortcuts"],
						DEFAULT_VOICE_SHORTCUTS,
						strict,
					)
				: { ...DEFAULT_VOICE_SHORTCUTS },
		lan:
			legacyLan !== undefined
				? normalizeVoiceLanSection(legacyLan, DEFAULT_VOICE_LAN_SECTION, strict)
				: { ...DEFAULT_VOICE_LAN_SECTION },
		openai:
			rawOpenai !== undefined
				? normalizeOpenAIVoiceSection(rawOpenai, DEFAULT_OPENAI_VOICE_SECTION)
				: structuredClone(DEFAULT_OPENAI_VOICE_SECTION),
		grok:
			rawGrok !== undefined
				? normalizeGrokVoiceSection(rawGrok, DEFAULT_GROK_VOICE_SECTION, strict)
				: { ...DEFAULT_GROK_VOICE_SECTION },
		gemini:
			value["gemini"] === undefined
				? { ...DEFAULT_GEMINI_VOICE_SECTION }
				: normalizeGeminiVoiceSection(
						value["gemini"],
						DEFAULT_GEMINI_VOICE_SECTION,
						strict,
					),
	};
}

function deepMergeRecords(
	base: Record<string, unknown>,
	override: Record<string, unknown>,
): Record<string, unknown> {
	const merged: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(override)) {
		if (value === undefined) continue;
		const previous = merged[key];
		merged[key] =
			isRecord(previous) && isRecord(value)
				? deepMergeRecords(previous, value)
				: value;
	}
	return merged;
}

/**
 * Strip machine/startup-only fields from a trusted project override document
 * before layering onto global voice settings.
 */
function stripGlobalOnlyProjectFields(
	document: Record<string, unknown>,
): Record<string, unknown> {
	const next: Record<string, unknown> = { ...document };
	delete next["shortcuts"];
	if (isRecord(next["openai"])) {
		const openai: Record<string, unknown> = { ...next["openai"] };
		delete openai["audioSetupCompleted"];
		delete openai["customRustBinariesDir"];
		next["openai"] = openai;
	}
	return next;
}

/**
 * Layer trusted project overrides onto global voice config.
 * Explicit `openai.contextModel: null` overrides a global summary model and
 * automatically disables `refreshRealtimeAfterCompaction`.
 */
export function resolveEffectiveVoiceConfig(
	globalConfig: VoiceConfig,
	projectDocument: Record<string, unknown> | undefined,
): VoiceConfig {
	if (!projectDocument) return globalConfig;
	const safeOverride = stripGlobalOnlyProjectFields(projectDocument);
	const merged = deepMergeRecords(
		globalConfig as unknown as Record<string, unknown>,
		safeOverride,
	);
	// Preserve explicit null contextModel even if deepMergeRecords encountered an object.
	const projectOpenai = isRecord(safeOverride["openai"])
		? safeOverride["openai"]
		: undefined;
	const mergedOpenai = isRecord(merged["openai"])
		? merged["openai"]
		: undefined;
	if (
		projectOpenai &&
		mergedOpenai &&
		Object.hasOwn(projectOpenai, "contextModel") &&
		(projectOpenai["contextModel"] === null ||
			projectOpenai["contextModel"] === "off")
	) {
		mergedOpenai["contextModel"] = null;
	}
	return normalizeVoiceConfig(merged, false);
}
