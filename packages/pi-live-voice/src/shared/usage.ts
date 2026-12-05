import type { AssistantMessage } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
	UsageRecord,
} from "@earendil-works/pi-coding-agent";

export type VoiceUsageSink = (record: UsageRecord) => void;

/** Capture at request or call start, not when an asynchronous reply arrives. */
export function voiceUsageSink(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
): VoiceUsageSink {
	const sessionId = ctx.sessionManager.getSessionId();
	return (record) => {
		const { usage } = record;
		if (usage.totalTokens <= 0 && usage.cost.total <= 0) return;
		try {
			// Pi invalidates captured contexts when replacing or reloading a session.
			if (ctx.sessionManager.getSessionId() !== sessionId) return;
		} catch {
			return;
		}
		try {
			pi.appendUsage(record);
		} catch (error) {
			ctx.ui.notify(
				`Could not record voice usage: ${error instanceof Error ? error.message : String(error)}`,
				"warning",
			);
		}
	};
}

export function recordVoiceCompletion(
	record: VoiceUsageSink,
	kind: "voice_context_summary" | "voice_task_preparation",
	message: AssistantMessage,
): void {
	record({
		kind,
		provider: message.provider,
		model: message.responseModel ?? message.model,
		usage: message.usage,
		note: `api: ${message.api}`,
	});
}
