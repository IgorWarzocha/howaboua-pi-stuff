import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type {
	TransferredVoiceControls,
	VoiceConfig,
	VoicePiEventName,
	VoiceProviderId,
	VoiceRemoteAppsHost,
} from "../types.ts";

export interface LanPlaybackDiagnostics {
	source: string;
	[key: string]: unknown;
}

export interface LanAudioSink {
	play(pcm: Buffer): void;
	clear(): void;
	drain(signal?: AbortSignal, seal?: () => Promise<void>): Promise<void>;
	setSpeakerSuppressed(suppressed: boolean): void;
	setStatus(status: string): void;
	broadcastControl(message: unknown): void;
	onTransferred(controls: TransferredVoiceControls): void;
	onTransferEnded(error?: Error): void;
}

export interface LanConversationHandle {
	readonly provider: VoiceProviderId;
	readonly inputMuted: boolean;
	sendAudio(pcm: Buffer): void;
	setInputMuted(muted: boolean): void;
	setInputTooQuiet(quiet: boolean): void;
	setInputActive(active: boolean): void;
	onDiagnostics?(diagnostics: LanPlaybackDiagnostics): void;
	onMuteChange?(listener: (muted: boolean) => void): () => void;
	stop(): Promise<void>;
	readonly transferred?: TransferredVoiceControls | undefined;
}

export interface LanDictationHandle {
	append(pcm: Buffer): void;
	finish(): Promise<string | undefined>;
	cancel(): Promise<void>;
}

export interface LanVoiceProviderBridge {
	readonly provider: VoiceProviderId;
	startConversation(options: {
		ctx: ExtensionContext;
		sink: LanAudioSink;
		signal: AbortSignal;
		takeoverToken?: string | undefined;
		arrival?: unknown;
		onEnded: (error?: Error) => void;
	}): Promise<LanConversationHandle>;
	startDictation(options: {
		ctx: ExtensionContext;
		onPartial?: ((text: string) => void) | undefined;
		onError: (error: Error) => void;
	}): Promise<LanDictationHandle>;
	hasWebSearch?(): boolean;
	validateSettingsPatch?(
		ctx: ExtensionContext,
		patch: Record<string, unknown>,
	): void;
}

export interface LanTakeoverOffer {
	certificate: string;
	token: string;
}

export interface LanTakeoverPreparation {
	readonly offer: LanTakeoverOffer;
	verify(value: unknown): Promise<void>;
	release(): void;
	cancel(): Promise<void>;
	start(port: number, arrival: unknown, signal?: AbortSignal): Promise<void>;
}

export interface UnifiedLanStatus {
	running: boolean;
	urls: string[];
	browserAttached: boolean;
	targetProvider: VoiceProviderId;
}

export interface UnifiedLanControllerHandle {
	status(): UnifiedLanStatus;
	getStatus(): Promise<UnifiedLanStatus>;
	getTargetProvider(): VoiceProviderId;
	setTargetProvider(provider: VoiceProviderId): void;
	isAudioBusy(): boolean;
	hasActiveConversation(): boolean;
	setEnabled(
		enabled: boolean,
		ctx: ExtensionContext,
	): Promise<UnifiedLanStatus>;
	runServerAction(
		ctx: ExtensionContext,
		action: "ensure" | "status" | "connect",
		options: {
			provider: VoiceProviderId;
			requestId?: string | undefined;
			browserRoute?: string | undefined;
			explicitUrl?: string | undefined;
		},
	): Promise<void>;
	startCreate(ctx: ExtensionContext): Promise<void>;
	prepareTakeover(ctx: ExtensionContext): Promise<LanTakeoverPreparation>;
	releaseForTakeover(
		ctx: ExtensionContext,
		offer: LanTakeoverOffer | undefined,
		releaseAudio: (beforeStop?: () => Promise<void>) => Promise<void>,
		verify: (proof: { port: number; token: string }) => Promise<void>,
	): Promise<number | undefined>;
	piEvent(eventName: VoicePiEventName, event: unknown): void;
	agentStarted(): void;
	agentSettled(): void;
	assistantMessage(message: unknown): void;
	uiPromptStarted(title?: string): void;
	uiPromptEnded(working: boolean): void;
	stop(ctx?: ExtensionContext): Promise<void>;
	dispose(): Promise<void>;
}

export interface UnifiedLanControllerDeps {
	pi: ExtensionAPI;
	agentDir: string;
	configPath: string;
	remoteApps: VoiceRemoteAppsHost;
	getGlobalConfig(): VoiceConfig;
	getEffectiveConfig(ctx?: ExtensionContext): VoiceConfig;
	writeGlobalConfig(
		config: VoiceConfig,
	): { ok: true } | { ok: false; error: string };
	onConfigChanged?(config: VoiceConfig): void;
	isAnyVoiceActive(): boolean;
	getActiveVoiceProvider(): VoiceProviderId | undefined;
	getProviderBridge(provider: VoiceProviderId): Promise<LanVoiceProviderBridge>;
	getProviderBridgeIfLoaded(
		provider: VoiceProviderId,
	): LanVoiceProviderBridge | undefined;
	sendUserMessage(text: string, ctx: ExtensionContext): void;
}
