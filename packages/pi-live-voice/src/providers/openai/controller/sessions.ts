import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { voiceUsageSink } from "../../../shared/usage.ts";
import type { VoiceAudioDiagnostics } from "../helper-protocol.ts";
import type { OpenAIProviderConfig } from "../config-adapter.ts";
import type { CodexVoiceAuth } from "../auth.ts";
import type { RealtimeInitialMessageItem } from "../context.ts";
import type { RealtimePeer } from "../conversation/peer.ts";
import type { RealtimeConversation } from "../conversation/session.ts";
import type { RealtimeVoiceEventDetails } from "../conversation/wire.ts";
import type { CodexDictationSession } from "../dictation/session.ts";
import { rewriteTaskDelegation } from "../task-delegation.ts";
import type { RealtimeVoiceTurn } from "../turns.ts";
import { realtimeRequestModel } from "../openai/constants.ts";
import { observeOpenAIVoiceUsage } from "../usage.ts";

interface SessionLifecycle<T> {
	stillAuthorizing(): boolean;
	onCreated(session: T): void;
	isCurrent(session: T): boolean;
	onActive(session: T): void;
	onError(session: T, error: Error): void;
	onStatus(status: string): void;
}

interface RealtimeSessionLifecycle extends SessionLifecycle<RealtimeConversation> {
	onEndCall(session: RealtimeConversation): void;
	onDrop(session: RealtimeConversation, error: Error): void;
	onTurn(session: RealtimeConversation, turn: RealtimeVoiceTurn): void;
	onUserTranscript(transcript: string): void;
	onTranscriptTail(transcript: string): void;
	onAudioDiagnostics(diagnostics: VoiceAudioDiagnostics): void;
	onEvent(event: RealtimeVoiceEventDetails): void;
}

interface DictationSessionLifecycle extends SessionLifecycle<CodexDictationSession> {
	onTranscript(transcript: string): void;
}

export async function startControllerConversation(options: {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	auth: CodexVoiceAuth;
	config: OpenAIProviderConfig;
	instructions: string;
	initialItems?: RealtimeInitialMessageItem[] | undefined;
	inputMuted?: boolean | undefined;
	greeting?: "fresh" | "contextual" | "handoff" | undefined;
	peer?: RealtimePeer | undefined;
	signal?: AbortSignal | undefined;
	lifecycle: RealtimeSessionLifecycle;
}): Promise<void> {
	if (options.signal?.aborted) {
		await options.peer?.close();
		return;
	}
	const { RealtimeConversation } = await import("../conversation/session.ts");
	if (!options.lifecycle.stillAuthorizing() || options.signal?.aborted) {
		await options.peer?.close();
		return;
	}
	const realtimePeer =
		options.peer ??
		new (await import("../conversation/native-peer.ts")).NativeRealtimePeer();
	if (!options.lifecycle.stillAuthorizing() || options.signal?.aborted) {
		await realtimePeer.close();
		return;
	}
	const record = voiceUsageSink(options.pi, options.ctx);
	let session!: RealtimeConversation;
	session = new RealtimeConversation(
		{
			onError: (error) => options.lifecycle.onError(session, error),
			onDrop: (error) => options.lifecycle.onDrop(session, error),
			onStatus: options.lifecycle.onStatus,
			onEndCall: () => options.lifecycle.onEndCall(session),
			onTurn: (turn) => options.lifecycle.onTurn(session, turn),
			onUserTranscript: options.lifecycle.onUserTranscript,
			onTranscriptTail: options.lifecycle.onTranscriptTail,
			onAudioDiagnostics: options.lifecycle.onAudioDiagnostics,
			rewriteDelegation: (turn, signal) => {
				const model = options.ctx.model;
				if (options.config.voice.model === "api-live-1.1" && !model)
					throw new Error("Select a Pi model before delegating voice work.");
				const voice =
					options.config.voice.model === "api-live-1.1" && model
						? {
								...options.config.voice,
								taskDelegationModel: `${model.provider}/${model.id}`,
							}
						: options.config.voice;
				return rewriteTaskDelegation(options.ctx, voice, turn, signal, record);
			},
			onDelegationError: (error) =>
				options.ctx.ui.notify(error.message, "error"),
			onEvent: options.lifecycle.onEvent,
			// Codex Live has no public token meter. API Live uses audio seconds
			// with client delegation, so its Pi work is metered by Pi itself.
			...(options.auth.realtime
				? {
						onUsageEvent: observeOpenAIVoiceUsage(
							record,
							options.config.voice.apiProvider,
							realtimeRequestModel(options.config.voice.model),
						),
					}
				: {}),
		},
		realtimePeer,
		options.config.voice.model === "api-live-1.1"
			? "api-live"
			: options.config.voice.model === "codex-live-1.1"
				? "codex"
				: "realtime",
	);
	options.lifecycle.onCreated(session);
	if (options.signal?.aborted) {
		await session.close();
		return;
	}
	const closeOnAbort = () => {
		void session.close();
	};
	options.signal?.addEventListener("abort", closeOnAbort, { once: true });
	try {
		await session.start(
			options.auth,
			options.config,
			options.instructions,
			options.initialItems,
			options.inputMuted,
		);
	} finally {
		options.signal?.removeEventListener("abort", closeOnAbort);
	}
	if (options.lifecycle.isCurrent(session)) {
		session.markEstablished();
		options.lifecycle.onActive(session);
		if (options.greeting) {
			setTimeout(() => {
				if (options.lifecycle.isCurrent(session))
					session.greet(
						options.greeting === "contextual",
						options.greeting === "handoff",
					);
			}, 0).unref?.();
		}
	} else await session.close();
}

export async function startControllerDictation(options: {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	auth: CodexVoiceAuth;
	config: OpenAIProviderConfig;
	lifecycle: DictationSessionLifecycle;
}): Promise<void> {
	const { CodexDictationSession } = await import("../dictation/session.ts");
	if (!options.lifecycle.stillAuthorizing()) return;
	let session!: CodexDictationSession;
	session = new CodexDictationSession({
		onError: (error) => options.lifecycle.onError(session, error),
		onStatus: options.lifecycle.onStatus,
		onTranscript: options.lifecycle.onTranscript,
		onUsageEvent: observeOpenAIVoiceUsage(
			voiceUsageSink(options.pi, options.ctx),
			"openai-codex",
		),
	});
	options.lifecycle.onCreated(session);
	await session.start(options.auth, options.config);
	if (options.lifecycle.isCurrent(session)) options.lifecycle.onActive(session);
	else await session.close();
}
