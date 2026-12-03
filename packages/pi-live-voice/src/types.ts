import type {
	ExtensionAPI,
	ExtensionContext,
	Theme,
} from "@earendil-works/pi-coding-agent";
import type { SettingItem } from "@earendil-works/pi-tui";
import type {
	LanVoiceProviderBridge,
	UnifiedLanControllerHandle,
	UnifiedLanStatus,
} from "./lan/bridge.ts";

export const VOICE_PROVIDERS = ["openai", "grok", "gemini"] as const;
export type VoiceProviderId = (typeof VOICE_PROVIDERS)[number];
export const VOICE_PROVIDER_LABELS = {
	openai: "OpenAI",
	grok: "Grok",
	gemini: "Gemini",
} satisfies Record<VoiceProviderId, string>;

export type VoiceAudioTransport = "webrtc" | "pcm24";

type DictationShortcutMode = "push" | "toggle";

export interface VoiceShortcutsConfig {
	voice: string;
	dictation: string;
	dictationMode: DictationShortcutMode;
	mute: string;
	server: string;
}

export interface VoiceLanSection {
	customWebApp: boolean;
	customWebAppPath?: string | undefined;
	port?: number | undefined;
}

export const OPENAI_VOICE_MODELS = [
	"codex-live-1.1",
	"api-live-1.1",
	"realtime-2.1",
	"realtime-2.1-mini",
] as const;
export type OpenAIVoiceModel = (typeof OPENAI_VOICE_MODELS)[number];

export const OPENAI_VOICE_MODEL_OPTIONS = {
	"codex-live-1.1": { label: "Codex Live (OAuth)", kind: "codex" },
	"api-live-1.1": { label: "GPT Live 1.1 (API)", kind: "live" },
	"realtime-2.1": { label: "GPT-Realtime-2.1 (API)", kind: "realtime" },
	"realtime-2.1-mini": {
		label: "GPT-Realtime-2.1 Mini (API)",
		kind: "realtime",
	},
} as const satisfies Record<
	OpenAIVoiceModel,
	{ label: string; kind: "codex" | "live" | "realtime" }
>;

export const OPENAI_REALTIME_VOICES = [
	"alloy",
	"ash",
	"ballad",
	"coral",
	"echo",
	"sage",
	"shimmer",
	"verse",
	"marin",
	"cedar",
] as const;
export type OpenAIRealtimeVoice = (typeof OPENAI_REALTIME_VOICES)[number];

export const OPENAI_V3_VOICES = [
	"juniper",
	"maple",
	"spruce",
	"ember",
	"vale",
	"breeze",
	"arbor",
	"sol",
	"cove",
] as const;
export type OpenAIV3Voice = (typeof OPENAI_V3_VOICES)[number];

export const OPENAI_CONTEXT_REASONING_LEVELS = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
] as const;
export type OpenAIContextReasoning =
	(typeof OPENAI_CONTEXT_REASONING_LEVELS)[number];

export interface VoiceContextModel {
	provider: string;
	modelId: string;
}

export type OpenAIContextModelSetting = VoiceContextModel | "current" | null;

export interface OpenAIVoiceSection {
	model: OpenAIVoiceModel;
	apiProvider: string;
	realtimeVoice: OpenAIRealtimeVoice;
	realtimeAlternateVoice: OpenAIRealtimeVoice;
	webSearch: boolean;
	v3Voice: OpenAIV3Voice;
	v3AlternateVoice: OpenAIV3Voice;
	autoResumeRealtime: boolean;
	refreshRealtimeAfterCompaction: boolean;
	audioSetupCompleted: boolean;
	delegationAcknowledgements: boolean;
	forwardReasoningSummaries: boolean;
	contextModel: OpenAIContextModelSetting;
	contextReasoning: OpenAIContextReasoning;
	taskDelegationModel: string;
	taskDelegationReasoning: OpenAIContextReasoning;
	inputDevice?: string | undefined;
	outputDevice?: string | undefined;
	customRustBinariesDir?: string | undefined;
}

export const GROK_VOICES = [
	"altair",
	"ara",
	"atlas",
	"aurora",
	"carina",
	"castor",
	"celeste",
	"cosmo",
	"eve",
	"helios",
	"helix",
	"iris",
	"kepler",
	"leo",
	"liora",
	"lumen",
	"luna",
	"lux",
	"naksh",
	"orion",
	"perseus",
	"rex",
	"rigel",
	"sal",
	"sirius",
	"ursa",
	"zagan",
	"zenith",
] as const;

export const GROK_MODELS = [
	"grok-voice-latest",
	"grok-voice-think-fast-2.0",
] as const;

export const GROK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export const GROK_CONTEXT_REASONING_LEVELS = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
] as const;
export type GrokContextReasoning =
	(typeof GROK_CONTEXT_REASONING_LEVELS)[number];

type GrokAccessMode = "oauth" | "api_key";
type GrokReasoningMode = "high" | "none";

export interface GrokVoiceSection {
	access: GrokAccessMode;
	voice: string;
	alternateVoice: string;
	model: string;
	speed: number;
	silenceSeconds: number;
	language: string;
	reasoning: GrokReasoningMode;
	webSearch: boolean;
	autoResume: boolean;
	microphone: string;
	speaker: string;
	contextModel: string;
	contextReasoning: GrokContextReasoning;
}

export const GEMINI_LIVE_MODEL = "gemini-4-live";
export const GEMINI_TRANSCRIBE_MODEL = "gemini-3.5-transcribe-live";

export const GEMINI_THINKING_LEVELS = [
	"",
	"MINIMAL",
	"LOW",
	"MEDIUM",
	"HIGH",
] as const;
export const GEMINI_ACTIVITY_DETECTION = ["automatic", "manual"] as const;
export const GEMINI_SPEECH_START_SENSITIVITIES = [
	"",
	"START_SENSITIVITY_HIGH",
	"START_SENSITIVITY_LOW",
] as const;
export const GEMINI_SPEECH_END_SENSITIVITIES = [
	"",
	"END_SENSITIVITY_HIGH",
	"END_SENSITIVITY_LOW",
] as const;
export const GEMINI_ACTIVITY_HANDLING = [
	"",
	"START_OF_ACTIVITY_INTERRUPTS",
	"NO_INTERRUPTION",
] as const;
export const GEMINI_TURN_COVERAGE = [
	"",
	"TURN_INCLUDES_ONLY_ACTIVITY",
	"TURN_INCLUDES_ALL_INPUT",
	"TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO",
] as const;

export interface GeminiVoiceSection {
	/** Preset speaker ID. Empty leaves voice selection to Google. */
	voice: string;
	contextModel: string;
	languageCode: string;
	thinkingLevel: (typeof GEMINI_THINKING_LEVELS)[number];
	activityDetection: (typeof GEMINI_ACTIVITY_DETECTION)[number];
	startOfSpeechSensitivity: (typeof GEMINI_SPEECH_START_SENSITIVITIES)[number];
	endOfSpeechSensitivity: (typeof GEMINI_SPEECH_END_SENSITIVITIES)[number];
	prefixPaddingMs: number | null;
	silenceDurationMs: number | null;
	activityHandling: (typeof GEMINI_ACTIVITY_HANDLING)[number];
	turnCoverage: (typeof GEMINI_TURN_COVERAGE)[number];
}

export interface VoiceConfig {
	provider: VoiceProviderId;
	shortcuts: VoiceShortcutsConfig;
	lan: VoiceLanSection;
	openai: OpenAIVoiceSection;
	grok: GrokVoiceSection;
	gemini: GeminiVoiceSection;
}

export interface RealtimeVoicePromptReport {
	id: string;
	active: boolean;
	prompt: string;
}

export interface VoiceHandoffChannel {
	send(message: unknown): void;
	onMessage(listener: (message: unknown) => void): () => void;
	onClose(listener: (error: Error) => void): () => void;
	close(): void;
}

export interface TransferredVoiceControls {
	readonly inputMuted: boolean;
	setInputMuted(muted: boolean): void;
	stop(): Promise<void>;
	stopCall?(): Promise<void>;
	startCall?(): Promise<void>;
	sendText(text: string): Promise<void>;
	rpc(body: Record<string, unknown>): Promise<unknown>;
	onSessionEvent(listener: (event: string, data: unknown) => void): () => void;
}

export interface VoiceLanServiceStatus {
	running: boolean;
	urls: string[];
}

export type VoiceRemoteAppUpdate =
	| { state: unknown; event?: never; data?: never }
	| { event: string; data: unknown; state?: never };

export interface VoiceRemoteAppProvider {
	id: string;
	root: string;
	snapshot(): unknown;
	subscribe(listener: (update: VoiceRemoteAppUpdate) => void): () => void;
}

export interface VoiceRemoteAppMessage {
	type: "app.event" | "app.state";
	app: string;
	event?: string | undefined;
	data: unknown;
}

export interface VoiceRemoteStaticAsset {
	contentType: string;
	path: string;
}

export type VoiceRemoteAppRoute =
	| { kind: "none" }
	| { kind: "missing" }
	| { kind: "redirect"; location: string }
	| { kind: "asset"; asset: VoiceRemoteStaticAsset };

export interface VoiceRemoteAppsHost {
	apps(): Array<{ id: string; path: string }>;
	route(path: string): VoiceRemoteAppRoute;
	snapshot(): VoiceRemoteAppMessage | undefined;
	onMessage(listener: (message: VoiceRemoteAppMessage) => void): () => void;
}

export type VoiceShortcutAction =
	| "voice"
	| "dictate-toggle"
	| "dictate-start"
	| "dictate-finish"
	| "mute";

export type VoicePiEventName =
	| "session_start"
	| "session_tree"
	| "session_shutdown"
	| "session_info_changed"
	| "session_before_compact"
	| "session_compact"
	| "input"
	| "agent_start"
	| "agent_end"
	| "agent_settled"
	| "turn_start"
	| "turn_end"
	| "message_start"
	| "message_update"
	| "message_end"
	| "tool_call"
	| "tool_result"
	| "tool_execution_start"
	| "tool_execution_update"
	| "tool_execution_end"
	| "model_select"
	| "thinking_level_select"
	| "ui_prompt_start"
	| "ui_prompt_end";

export interface VoiceProviderRuntimeDeps {
	pi: ExtensionAPI;
	getGlobalConfig(): VoiceConfig;
	getEffectiveConfig(ctx?: ExtensionContext): VoiceConfig;
	writeGlobalConfig(
		config: VoiceConfig,
	): { ok: true } | { ok: false; error: string };
	getConfigPath(): string;
	getContext(): ExtensionContext | undefined;
	remoteApps: VoiceRemoteAppsHost;
	lan: UnifiedLanControllerHandle;
}

export interface VoiceProviderRuntime {
	readonly provider: VoiceProviderId;
	readonly audioTransport: VoiceAudioTransport;
	createLanBridge(): LanVoiceProviderBridge;
	handleLocal(ctx: ExtensionContext): Promise<void>;
	handleDictate(ctx: ExtensionContext): Promise<void>;
	handleCancel(ctx: ExtensionContext): Promise<void>;
	handleMute(ctx: ExtensionContext): Promise<void> | void;
	handleStop(ctx: ExtensionContext): Promise<void>;
	handleSetup(ctx: ExtensionContext): Promise<void>;
	handleShortcut(
		action: VoiceShortcutAction,
		ctx: ExtensionContext,
	): Promise<void>;
	handleTerminalInput?(
		data: string,
		ctx: ExtensionContext,
	): { consume?: boolean } | undefined;
	handlePromptAnnouncement(report: RealtimeVoicePromptReport): void;
	handlePiEvent(
		eventName: VoicePiEventName,
		event: unknown,
		ctx: ExtensionContext,
	): Promise<void> | void;
	handoffStatus(): { active: boolean; busy: boolean };
	handoffDepart(channel: VoiceHandoffChannel): Promise<void>;
	handoffArrive(
		channel: VoiceHandoffChannel,
		continuity: string,
	): Promise<void>;
	isBusy(): boolean;
	isActive(): boolean;
	formatStatus(config: VoiceConfig): string;
	dispose(): Promise<void>;
}

export type VoiceSettingsTab =
	| "Voice"
	| "Context"
	| "LAN / Tools"
	| "Shortcuts"
	| "Help";

export interface ProviderSettingField extends SettingItem {
	tab: "Voice" | "Context" | "LAN / Tools";
	rebuildOnChange?: boolean | undefined;
	apply?(
		value: string,
		config: VoiceConfig,
	): VoiceConfig | Promise<VoiceConfig | undefined> | undefined;
}

export interface ProviderSettingsContext {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	theme: Theme;
	tui: { requestRender(): void };
	getConfig(): VoiceConfig;
	saveConfig(next: VoiceConfig): boolean;
	reportError(error: unknown): void;
	setInSubmenu(inSubmenu: boolean): void;
	getRuntimeIfLoaded(): VoiceProviderRuntime | undefined;
	ensureRuntime(): Promise<VoiceProviderRuntime>;
	getLanStatus(): UnifiedLanStatus;
	setLanEnabled(enabled: boolean): Promise<UnifiedLanStatus>;
}

export interface ProviderSettingsDescriptor {
	readonly provider: VoiceProviderId;
	readonly label: string;
	readonly subtitle: string;
	buildFields(
		config: VoiceConfig,
		context: ProviderSettingsContext,
	): ProviderSettingField[];
	buildToolsSummary?(context: ProviderSettingsContext): string[];
	buildDetails?(
		config: VoiceConfig,
		context: ProviderSettingsContext,
	): string[];
	buildHelpLines(
		config: VoiceConfig,
		context: ProviderSettingsContext,
	): string[];
}

export interface HostSettingsIdentity {
	provider: VoiceProviderId;
	configPath: string;
}

export interface HostSettingsModelEntry {
	provider: string;
	modelId: string;
}

export interface HostSettingsOptions {
	/** Use the host Pi SDK's getAgentDir(), never a project directory. */
	agentDir: string;
	/** Host Pi model registry's available catalog. */
	models: HostSettingsModelEntry[];
	/** Provider slice to inspect or patch; defaults to the configured active provider. */
	provider?: VoiceProviderId | undefined;
	patch?: Record<string, unknown> | undefined;
	/** Required for writes; echo the identity from the last read. */
	identity?: HostSettingsIdentity | undefined;
}

export interface HostSettingsResult {
	config: Record<string, unknown>;
	scope: "Global";
	identity: HostSettingsIdentity;
	activeProvider?: VoiceProviderId | undefined;
	[catalogKey: string]: unknown;
}
