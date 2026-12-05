import type { GeminiVoiceSection } from "../../types.ts";

/** Only Gemini 4 Live conversation settings. Dictation has its own manual turn protocol. */
export function geminiConversationConfig(config: GeminiVoiceSection) {
	const {
		voice,
		languageCode,
		thinkingLevel,
		activityDetection,
		activityHandling,
		turnCoverage,
		startOfSpeechSensitivity,
		endOfSpeechSensitivity,
		prefixPaddingMs,
		silenceDurationMs,
	} = config;
	return {
		generationConfig: {
			responseModalities: ["AUDIO"],
			...(voice || languageCode
				? {
						speechConfig: {
							...(voice
								? { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
								: {}),
							...(languageCode ? { languageCode } : {}),
						},
					}
				: {}),
			...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
		},
		realtimeInputConfig: {
			automaticActivityDetection:
				activityDetection === "manual"
					? { disabled: true }
					: {
							...(startOfSpeechSensitivity ? { startOfSpeechSensitivity } : {}),
							...(endOfSpeechSensitivity ? { endOfSpeechSensitivity } : {}),
							...(prefixPaddingMs !== null ? { prefixPaddingMs } : {}),
							...(silenceDurationMs !== null ? { silenceDurationMs } : {}),
						},
			...(activityHandling ? { activityHandling } : {}),
			...(turnCoverage ? { turnCoverage } : {}),
		},
	};
}
