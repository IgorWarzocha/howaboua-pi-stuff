import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { VoicePiEventName, VoiceProviderId } from "../types.ts";
import type {
	UnifiedLanControllerDeps,
	UnifiedLanControllerHandle,
	UnifiedLanStatus,
} from "./bridge.ts";

interface LazyVoiceLanController extends UnifiedLanControllerHandle {
	forwardPiEvent(
		eventName: VoicePiEventName,
		event: unknown,
		ctx: ExtensionContext,
	): void;
}

export function createLazyVoiceLanController(
	getDeps: () => UnifiedLanControllerDeps,
	getConfiguredProvider: () => VoiceProviderId,
): LazyVoiceLanController {
	// Lazily instantiated unified LAN server controller (zero eager ws/selfsigned imports).
	let lanController: UnifiedLanControllerHandle | undefined;
	let lanControllerPending: Promise<UnifiedLanControllerHandle> | undefined;
	let lanTargetProvider: VoiceProviderId | undefined;

	const ensureLanController = async (): Promise<UnifiedLanControllerHandle> => {
		if (lanController) return lanController;
		if (!lanControllerPending) {
			lanControllerPending = (async () => {
				const { createUnifiedLanController } = await import("./controller.ts");

				const created = createUnifiedLanController(getDeps());
				if (lanTargetProvider) created.setTargetProvider(lanTargetProvider);
				lanController = created;
				return created;
			})().finally(() => {
				lanControllerPending = undefined;
			});
		}
		return lanControllerPending;
	};

	return {
		status(): UnifiedLanStatus {
			if (lanController) return lanController.status();
			return {
				running: false,
				urls: [],
				browserAttached: false,
				targetProvider: lanTargetProvider ?? getConfiguredProvider(),
			};
		},
		async getStatus(): Promise<UnifiedLanStatus> {
			if (lanController) return lanController.getStatus();
			return this.status();
		},
		getTargetProvider(): VoiceProviderId {
			if (lanController) return lanController.getTargetProvider();
			return lanTargetProvider ?? getConfiguredProvider();
		},
		setTargetProvider(provider: VoiceProviderId): void {
			lanTargetProvider = provider;
			lanController?.setTargetProvider(provider);
		},
		isAudioBusy(): boolean {
			return lanController?.isAudioBusy() ?? false;
		},
		hasActiveConversation(): boolean {
			return lanController?.hasActiveConversation() ?? false;
		},
		async setEnabled(
			enabled: boolean,
			ctx: ExtensionContext,
		): Promise<UnifiedLanStatus> {
			if (!enabled && !lanController) return this.status();
			const controller = await ensureLanController();
			return controller.setEnabled(enabled, ctx);
		},
		async runServerAction(ctx, action, options): Promise<void> {
			const controller = await ensureLanController();
			return controller.runServerAction(ctx, action, options);
		},
		async startCreate(ctx): Promise<void> {
			const controller = await ensureLanController();
			return controller.startCreate(ctx);
		},
		async prepareTakeover(ctx) {
			const controller = await ensureLanController();
			return controller.prepareTakeover(ctx);
		},
		async releaseForTakeover(ctx, offer, releaseAudio, verify) {
			if (!lanController) return undefined;
			return lanController.releaseForTakeover(ctx, offer, releaseAudio, verify);
		},
		forwardPiEvent(
			eventName: VoicePiEventName,
			event: unknown,
			ctx: ExtensionContext,
		): void {
			if (lanController) {
				if (eventName === "agent_start") lanController.agentStarted();
				else if (eventName === "agent_settled") lanController.agentSettled();
				else if (
					eventName === "message_end" &&
					event &&
					typeof event === "object" &&
					"message" in event &&
					event.message &&
					typeof event.message === "object" &&
					"role" in event.message &&
					event.message.role === "assistant"
				) {
					lanController.assistantMessage(event.message);
				} else if (
					eventName === "ui_prompt_start" &&
					event &&
					typeof event === "object" &&
					"title" in event &&
					typeof event.title === "string"
				) {
					lanController.uiPromptStarted(event.title);
				} else if (eventName === "ui_prompt_end") {
					lanController.uiPromptEnded(!ctx.isIdle());
				}
				if (eventName === "turn_end" && event && typeof event === "object") {
					const turnEvent = event as Record<string, unknown>;
					lanController.piEvent("turn_end", {
						type: turnEvent["type"],
						turnIndex: turnEvent["turnIndex"],
						message: turnEvent["message"],
						toolResults: turnEvent["toolResults"],
						messageEntryId: turnEvent["messageEntryId"],
						toolResultEntryIds: turnEvent["toolResultEntryIds"],
						outcome: turnEvent["outcome"],
					});
				} else if (
					eventName !== "session_tree" &&
					eventName !== "session_before_compact"
				) {
					lanController.piEvent(eventName, event);
				}
			}
		},
		piEvent(eventName, event): void {
			lanController?.piEvent(eventName, event);
		},
		agentStarted(): void {
			lanController?.agentStarted();
		},
		agentSettled(): void {
			lanController?.agentSettled();
		},
		assistantMessage(message): void {
			lanController?.assistantMessage(message);
		},
		uiPromptStarted(title): void {
			lanController?.uiPromptStarted(title);
		},
		uiPromptEnded(working): void {
			lanController?.uiPromptEnded(working);
		},
		async stop(ctx?: ExtensionContext): Promise<void> {
			if (!lanController) return;
			await lanController.stop(ctx);
		},
		async dispose(): Promise<void> {
			const current = lanController;
			lanController = undefined;
			if (current) await current.dispose();
		},
	};
}
