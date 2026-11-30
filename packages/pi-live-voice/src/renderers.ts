import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";

const REALTIME_VOICE_TYPES = [
	"voice-realtime-voice",
	"gippity-realtime-voice",
	"codex-realtime-voice",
] as const;

const REALTIME_DELEGATION_TYPES = [
	"voice-realtime-delegation",
	"gippity-realtime-delegation",
	"codex-realtime-delegation",
] as const;

const REALTIME_USER_TRANSCRIPT_TYPES = [
	"voice-realtime-user-transcript",
	"gippity-realtime-user-transcript",
	"codex-realtime-user-transcript",
] as const;

const VOICE_CONTEXT_TYPES = [
	"voice-context",
	"gippity-voice-context",
	"codex-voice-context",
] as const;

const VOICE_MODE_TYPES = [
	"voice-mode",
	"gippity-voice-mode",
	"codex-voice-mode",
] as const;

const VOICE_SETUP_TYPES = [
	"voice-setup",
	"gippity-voice-setup",
	"codex-voice-setup",
] as const;

const REMOTE_CREATE_NOTICE_TYPES = [
	"voice-remote-create-notice",
	"gippity-remote-create-notice",
] as const;

const REMOTE_CREATE_PROMPT_TYPES = [
	"voice-remote-create-prompt",
	"gippity-remote-create-prompt",
] as const;

const CREATE_PROMPT_HEADERS = [
	"Voice custom remote web app creation was requested.",
	"GipPity custom remote web app creation was requested.",
] as const;

interface RealtimeVoiceDetails {
	input?: string | undefined;
	route?: "conversation" | "delegation" | undefined;
	error?: string | undefined;
}

interface VoiceModeDetails {
	mode?: "realtime" | "dictation" | undefined;
	state?: "started" | "ended" | undefined;
}

interface VoiceSetupDetails {
	instructions?: string | undefined;
}

interface VoiceContextDetails {
	summary?: string | undefined;
}

interface UserTranscriptDetails {
	transcript?: string | undefined;
}

interface CreateNoticeDetails {
	discoveryUrl?: string | undefined;
}

interface CreatePromptDetails extends CreateNoticeDetails {
	appDirectory?: string | undefined;
}

export function registerVoiceRenderers(pi: ExtensionAPI): void {
	for (const type of REALTIME_VOICE_TYPES) {
		pi.registerMessageRenderer<RealtimeVoiceDetails>(
			type,
			(message, _options, theme) => voiceTurnBox(message.details, theme),
		);
		pi.registerEntryRenderer<RealtimeVoiceDetails>(
			type,
			(entry, _options, theme) => voiceTurnBox(entry.data, theme),
		);
	}

	for (const type of REALTIME_DELEGATION_TYPES) {
		pi.registerMessageRenderer<RealtimeVoiceDetails>(
			type,
			(message, _options, theme) => userTurnBox(message.details, theme),
		);
		pi.registerEntryRenderer<RealtimeVoiceDetails>(
			type,
			(entry, _options, theme) => delegationEntryBox(entry.data, theme),
		);
	}

	for (const type of REALTIME_USER_TRANSCRIPT_TYPES) {
		pi.registerEntryRenderer<UserTranscriptDetails>(
			type,
			(entry, _options, theme) => {
				const transcript =
					typeof entry.data?.transcript === "string"
						? entry.data.transcript
						: "Voice transcript unavailable.";
				return voiceBox(theme, "You said", transcript);
			},
		);
	}

	for (const type of VOICE_CONTEXT_TYPES) {
		pi.registerEntryRenderer<VoiceContextDetails>(
			type,
			(entry, _options, theme) => {
				const summary =
					typeof entry.data?.summary === "string"
						? entry.data.summary
						: "No voice context summary.";
				return voiceBox(theme, "Voice Context", summary);
			},
		);
	}

	for (const type of VOICE_MODE_TYPES) {
		pi.registerMessageRenderer<VoiceModeDetails>(
			type,
			(message, _options, theme) => voiceModeBox(message.details, theme),
		);
		pi.registerEntryRenderer<VoiceModeDetails>(type, (entry, _options, theme) =>
			voiceModeBox(entry.data, theme),
		);
	}

	for (const type of VOICE_SETUP_TYPES) {
		pi.registerMessageRenderer<VoiceSetupDetails>(
			type,
			(message, _options, theme) => {
				const instructions =
					typeof message.details?.instructions === "string"
						? message.details.instructions
						: typeof message.content === "string"
							? message.content
							: "Voice audio setup is required.";
				return voiceBox(theme, "Voice Setup", instructions);
			},
		);
	}

	for (const type of REMOTE_CREATE_NOTICE_TYPES) {
		pi.registerEntryRenderer<CreateNoticeDetails>(
			type,
			(entry, _options, theme) =>
				voiceBox(
					theme,
					"Voice Remote",
					`No custom web app is connected.\nRun /live-voice create to have Pi build one.\nDiscovery: ${entry.data?.discoveryUrl ?? "unavailable"}`,
				),
		);
	}

	for (const type of REMOTE_CREATE_PROMPT_TYPES) {
		pi.registerEntryRenderer<CreatePromptDetails>(
			type,
			(entry, _options, theme) =>
				voiceBox(
					theme,
					"Voice Web App",
					`Planning a custom remote in ${entry.data?.appDirectory ?? "the current project"}.\nContract: ${entry.data?.discoveryUrl ?? "unavailable"}\nPi will inspect the contract, then ask what you want.`,
				),
		);
	}

	pi.registerMarkdownTransformer((markdown, { messageType }) =>
		messageType === "user" && isLanRemoteCreatePrompt(markdown) ? "" : markdown,
	);

	// Final PCM transcripts are session entries, not Pi model messages.
	for (const [prefix, provider] of [
		["grok-realtime", "Grok"],
		["voice-pcm", "Gemini"],
	] as const) {
		pi.registerEntryRenderer<{
			role?: "user" | "assistant";
			text?: string;
			interrupted?: boolean;
		}>(`${prefix}-transcript`, (entry, _options, theme) => {
			const label =
				entry.data?.role === "user"
					? `You said · ${provider} voice`
					: `${provider} voice${entry.data?.interrupted ? " · interrupted" : ""}`;
			return voiceBox(theme, label, entry.data?.text ?? "");
		});
		pi.registerEntryRenderer<{ text?: string }>(
			`${prefix}-context`,
			(entry, _options, theme) =>
				voiceBox(theme, `${provider} voice context`, entry.data?.text ?? ""),
		);
		pi.registerEntryRenderer<{ request?: string }>(
			`${prefix}-delegation`,
			(_entry, _options, theme) => {
				const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
				box.addChild(
					new Text(
						theme.bold(theme.fg("customMessageLabel", `${provider} → Pi`)),
						0,
						0,
					),
				);
				return box;
			},
		);
	}
	pi.registerEntryRenderer<{ name?: string; args?: Record<string, unknown> }>(
		"grok-realtime-native-tool",
		(entry, options, theme) => {
			const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
			const args = entry.data?.args ?? {};
			const query = typeof args["query"] === "string" ? args["query"] : "";
			box.addChild(
				new Text(
					`${theme.bold(theme.fg("customMessageLabel", "Grok → Web search"))}\n${query}\n${theme.fg("dim", "Reported by xAI; results not exposed")}${options.expanded ? `\n${JSON.stringify(args, null, 2)}` : ""}`,
					0,
					0,
				),
			);
			return box;
		},
	);
}

function voiceTurnBox(
	details: RealtimeVoiceDetails | undefined,
	theme: Theme,
): Box {
	const input =
		typeof details?.input === "string" ? details.input : "Voice request";
	return voiceBox(theme, "Realtime Voice", input);
}

function delegationEntryBox(
	details: RealtimeVoiceDetails | undefined,
	theme: Theme,
): Box {
	if (typeof details?.error === "string" && details.error) {
		const input =
			typeof details.input === "string" && details.input
				? `${details.input}\n`
				: "";
		return voiceBox(
			theme,
			"Voice delegation",
			`${input}Not sent: ${details.error}`,
		);
	}
	return voiceBox(theme, "Task for Pi", details?.input ?? "Voice request");
}

function userTurnBox(
	details: RealtimeVoiceDetails | undefined,
	theme: Theme,
): Box {
	const input =
		typeof details?.input === "string" ? details.input : "Voice request";
	const box = new Box(1, 1, (text) => theme.bg("userMessageBg", text));
	box.addChild(new Text(theme.fg("userMessageText", input), 0, 0));
	return box;
}

function voiceModeBox(
	details: VoiceModeDetails | undefined,
	theme: Theme,
): Box {
	const mode = details?.mode === "dictation" ? "dictation" : "realtime";
	const state = details?.state === "ended" ? "ended" : "started";
	const display =
		state === "ended"
			? mode === "dictation"
				? "Ended · Subsequent prompts are ordinary typed input."
				: "Ended · The voice session has closed; any remaining transcript follows separately."
			: mode === "dictation"
				? "Active · Dictated prompts may contain recognition errors or missing punctuation."
				: "Active · A voice assistant is conversing with the user and may delegate work to Pi.";
	return voiceBox(
		theme,
		mode === "dictation" ? "Dictation" : "Realtime Voice",
		display,
	);
}

function voiceBox(theme: Theme, labelText: string, bodyText: string): Box {
	const label = theme.bold(theme.fg("customMessageLabel", labelText));
	const body = theme.fg("customMessageText", bodyText);
	const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
	box.addChild(new Text(`${label}\n${body}`, 0, 0));
	return box;
}

function isLanRemoteCreatePrompt(markdown: string): boolean {
	const lines = markdown.split("\n");
	return (
		lines.length >= 5 &&
		CREATE_PROMPT_HEADERS.some((header) => lines[0] === header) &&
		lines[1]?.startsWith("Project directory: ") === true &&
		lines[2]?.startsWith("Config file: ") === true &&
		lines[3]?.startsWith("Live discovery and protocol documentation: ") === true
	);
}
