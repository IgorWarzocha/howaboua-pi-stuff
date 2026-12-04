import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { LazyVoiceRuntime } from "./lazy-runtime.ts";
import type {
	VoiceAudioTransport,
	VoiceHandoffChannel,
	VoiceProviderId,
} from "./types.ts";

const VOICE_HANDOFF_PROTOCOL = "@howaboua/pi/voice-handoff/v1";
const VOICE_HANDOFF_REQUEST = `${VOICE_HANDOFF_PROTOCOL}/request`;

interface VoiceHandoffDescriptor {
	protocol: typeof VOICE_HANDOFF_PROTOCOL;
	priority: number;
	audioTransport: VoiceAudioTransport;
	status(): { active: boolean; busy: boolean };
	depart(channel: VoiceHandoffChannel): Promise<void>;
	arrive(channel: VoiceHandoffChannel, continuity: string): Promise<void>;
}

interface VoiceHandoffRequest {
	protocol: typeof VOICE_HANDOFF_PROTOCOL;
	accept(service: VoiceHandoffDescriptor): void;
}

function isVoiceHandoffRequest(value: unknown): value is VoiceHandoffRequest {
	return Boolean(
		value &&
		typeof value === "object" &&
		"protocol" in value &&
		value.protocol === VOICE_HANDOFF_PROTOCOL &&
		"accept" in value &&
		typeof value.accept === "function",
	);
}

export function registerVoiceHandoff(
	pi: ExtensionAPI,
	lazyRuntime: Pick<LazyVoiceRuntime, "current" | "getRuntime" | "isSwitching">,
	getConfiguredProvider: () => VoiceProviderId,
): () => void {
	// Handoff v1 negotiates media, not provider. PCM arrivals use Gemini when
	// selected on the destination; otherwise keep Grok as the PCM default.
	const createHandoffDescriptor = (
		selectProvider: () => VoiceProviderId,
		audioTransport: VoiceAudioTransport,
	): VoiceHandoffDescriptor => ({
		protocol: VOICE_HANDOFF_PROTOCOL,
		priority: 30,
		audioTransport,
		status: () => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (!loaded) {
				return { active: false, busy: lazyRuntime.isSwitching() };
			}
			if (loaded.provider === provider) {
				return loaded.handoffStatus();
			}
			return {
				active: false,
				busy: lazyRuntime.isSwitching() || loaded.isBusy() || loaded.isActive(),
			};
		},
		depart: async (channel) => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (!loaded || loaded.provider !== provider) {
				throw new Error("No active voice call to transfer");
			}
			await loaded.handoffDepart(channel);
		},
		arrive: async (channel, continuity) => {
			const provider = selectProvider();
			const loaded = lazyRuntime.current();
			if (
				loaded &&
				loaded.provider !== provider &&
				(loaded.isBusy() || loaded.isActive())
			) {
				throw new Error(
					`${loaded.provider} voice or dictation is active; stop it before transferring ${provider} voice`,
				);
			}
			const runtime = await lazyRuntime.getRuntime(provider);
			await runtime.handoffArrive(channel, continuity);
		},
	});

	const openaiHandoff = createHandoffDescriptor(() => "openai", "webrtc");
	const pcmHandoff = createHandoffDescriptor(() => {
		const loaded = lazyRuntime.current();
		if (
			loaded?.audioTransport === "pcm24" &&
			(loaded.isActive() || loaded.isBusy())
		)
			return loaded.provider;
		return getConfiguredProvider() === "gemini" ? "gemini" : "grok";
	}, "pcm24");
	return pi.events.on(VOICE_HANDOFF_REQUEST, (value) => {
		if (!isVoiceHandoffRequest(value)) return;
		value.accept(openaiHandoff);
		value.accept(pcmHandoff);
	});
}
