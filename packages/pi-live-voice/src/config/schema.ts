import {
	GEMINI_ACTIVITY_DETECTION,
	GEMINI_ACTIVITY_HANDLING,
	GEMINI_SPEECH_END_SENSITIVITIES,
	GEMINI_SPEECH_START_SENSITIVITIES,
	GEMINI_THINKING_LEVELS,
	GEMINI_TURN_COVERAGE,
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
import {
	normalizeTaskDelegationModel,
	normalizeTextContextModel,
	parseModelReference,
} from "./model-reference.ts";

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

function booleanValue(value: unknown): boolean | undefined {
	return typeof value === "boolean" ? value : undefined;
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

function parseOpenAIContextReasoning(
	value: unknown,
): OpenAIContextReasoning | undefined {
	return OPENAI_CONTEXT_REASONING_LEVELS.find((level) => level === value);
}

export function normalizeOpenAIContextReasoning(
	value: unknown,
	fallback: OpenAIContextReasoning = DEFAULT_VOICE_CONTEXT_REASONING,
): OpenAIContextReasoning {
	return parseOpenAIContextReasoning(value) ?? fallback;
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

export function normalizeOpenAIContextModel(
	value: unknown,
): OpenAIContextModelSetting | undefined {
	if (value === null || value === "off") return null;
	if (value === "current") return "current";
	if (!isRecord(value)) return undefined;
	const provider = optionalBoundedString(value["provider"]);
	const modelId = optionalBoundedString(value["modelId"]);
	return provider && modelId && !provider.includes("/")
		? parseModelReference(`${provider}/${modelId}`)
		: undefined;
}

function clearableBoundedString(value: unknown): string | undefined {
	if (typeof value === "string" && !value.trim()) return "";
	return optionalBoundedString(value);
}

function normalizeOpenAIVoiceSection(
	value: unknown,
	strict: boolean,
): OpenAIVoiceSection {
	const base = DEFAULT_OPENAI_VOICE_SECTION;
	if (value === undefined) return structuredClone(base);
	if (!isRecord(value)) {
		if (strict)
			throw new Error("Invalid openai voice settings: expected an object");
		return structuredClone(base);
	}
	const read = <K extends keyof OpenAIVoiceSection>(
		key: K,
		parse: (raw: unknown) => OpenAIVoiceSection[K] | undefined,
		invalid = base[key],
	): OpenAIVoiceSection[K] => {
		const raw = value[key];
		if (raw === undefined) return base[key];
		const parsed = parse(raw);
		if (parsed !== undefined) return parsed;
		if (strict) throw new Error(`Invalid openai.${key}`);
		return invalid;
	};
	const inputDevice = read("inputDevice", clearableBoundedString);
	const outputDevice = read("outputDevice", clearableBoundedString);
	const customRustBinariesDir = read(
		"customRustBinariesDir",
		clearableBoundedString,
	);
	const contextModel = read("contextModel", normalizeOpenAIContextModel);
	const refreshRealtime = read("refreshRealtimeAfterCompaction", booleanValue);
	return {
		model: read("model", normalizeOpenAIVoiceModel),
		apiProvider: read("apiProvider", normalizeVoiceApiProvider, ""),
		realtimeVoice: read("realtimeVoice", normalizeOpenAIRealtimeVoice),
		realtimeAlternateVoice: read(
			"realtimeAlternateVoice",
			normalizeOpenAIRealtimeVoice,
		),
		webSearch: read("webSearch", booleanValue),
		v3Voice: read("v3Voice", normalizeOpenAIV3Voice),
		v3AlternateVoice: read("v3AlternateVoice", normalizeOpenAIV3Voice),
		autoResumeRealtime: read("autoResumeRealtime", booleanValue),
		refreshRealtimeAfterCompaction: contextModel !== null && refreshRealtime,
		audioSetupCompleted: read("audioSetupCompleted", booleanValue),
		delegationAcknowledgements: read(
			"delegationAcknowledgements",
			booleanValue,
		),
		forwardReasoningSummaries: read("forwardReasoningSummaries", booleanValue),
		contextModel,
		contextReasoning: read("contextReasoning", parseOpenAIContextReasoning),
		taskDelegationModel: read(
			"taskDelegationModel",
			normalizeTaskDelegationModel,
		),
		taskDelegationReasoning: read(
			"taskDelegationReasoning",
			parseOpenAIContextReasoning,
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
				const model = normalizeTextContextModel(supplied);
				if (model) result.contextModel = model;
				else if (strict)
					throw new Error(
						"Context model must be current, off, or provider/modelId",
					);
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

type GeminiEnumKey =
	| "activityDetection"
	| "activityHandling"
	| "startOfSpeechSensitivity"
	| "endOfSpeechSensitivity"
	| "thinkingLevel"
	| "turnCoverage";

const GEMINI_ENUMS: { [K in GeminiEnumKey]: readonly GeminiVoiceSection[K][] } =
	{
		activityDetection: GEMINI_ACTIVITY_DETECTION,
		activityHandling: GEMINI_ACTIVITY_HANDLING,
		startOfSpeechSensitivity: GEMINI_SPEECH_START_SENSITIVITIES,
		endOfSpeechSensitivity: GEMINI_SPEECH_END_SENSITIVITIES,
		thinkingLevel: GEMINI_THINKING_LEVELS,
		turnCoverage: GEMINI_TURN_COVERAGE,
	};

function readGeminiEnum<K extends GeminiEnumKey>(
	result: GeminiVoiceSection,
	key: K,
	value: unknown,
	strict: boolean,
): void {
	const values: readonly GeminiVoiceSection[K][] = GEMINI_ENUMS[key];
	const choice = values.find((entry) => entry === value);
	if (choice !== undefined) result[key] = choice;
	else if (strict)
		throw new Error(`Choose a supported Gemini value for ${key}`);
}

function geminiLanguageCode(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	if (!trimmed) return "";
	try {
		return Intl.getCanonicalLocales(trimmed)[0];
	} catch {
		return undefined;
	}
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
			const voice = typeof supplied === "string" ? supplied.trim() : undefined;
			if (voice !== undefined && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(voice))
				result.voice = voice;
			else if (strict)
				throw new Error("Enter a Gemini preset voice name or leave it blank");
		} else if (key === "contextModel") {
			const model = normalizeTextContextModel(supplied);
			if (model) result.contextModel = model;
			else if (strict)
				throw new Error(
					"Context model must be current, off, or provider/modelId",
				);
		} else if (key === "languageCode") {
			const code = geminiLanguageCode(supplied);
			if (code !== undefined) result.languageCode = code;
			else if (strict)
				throw new Error(
					"Enter one language code such as en-GB, or leave it blank",
				);
		} else if (key === "prefixPaddingMs" || key === "silenceDurationMs") {
			if (
				supplied === null ||
				(typeof supplied === "number" &&
					Number.isInteger(supplied) &&
					supplied >= 0 &&
					supplied <= 2_147_483_647)
			)
				result[key] = supplied;
			else if (strict)
				throw new Error(
					`${key} must be a nonnegative integer in milliseconds or blank`,
				);
		} else if (
			key === "activityDetection" ||
			key === "activityHandling" ||
			key === "startOfSpeechSensitivity" ||
			key === "endOfSpeechSensitivity" ||
			key === "thinkingLevel" ||
			key === "turnCoverage"
		) {
			readGeminiEnum(result, key, supplied, strict);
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
	// Older Live Voice configs stored LAN settings under openai.lan or grok.port.
	const rawOpenai = isRecord(value["openai"]) ? value["openai"] : undefined;
	const rawGrok = isRecord(value["grok"]) ? value["grok"] : undefined;
	const legacyLan =
		value["lan"] !== undefined
			? value["lan"]
			: isRecord(rawOpenai?.["lan"])
				? rawOpenai["lan"]
				: rawGrok && "port" in rawGrok && rawGrok["port"] !== undefined
					? { port: rawGrok["port"] }
					: undefined;
	const grokInput =
		rawGrok && "port" in rawGrok
			? Object.fromEntries(
					Object.entries(rawGrok).filter(([key]) => key !== "port"),
				)
			: rawGrok;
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
		openai: normalizeOpenAIVoiceSection(value["openai"], strict),
		grok:
			grokInput !== undefined
				? normalizeGrokVoiceSection(
						grokInput,
						DEFAULT_GROK_VOICE_SECTION,
						strict,
					)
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
