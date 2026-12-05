import {
	buildSessionContext,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
	completeContextSummary,
	extractTextContent,
	latestCompactionIsOpaque,
	requireNonEmptySummary,
	VOICE_CONTEXT_SYSTEM_PROMPT,
} from "../../shared/context-summary.ts";
import {
	projectContextBranch,
	trySummarizeNativeCompactionBranch,
} from "../../shared/pcc-bridges.ts";
import {
	DEFAULT_VOICE_CONTEXT_MODEL,
	type OpenAIProviderConfig,
	type VoiceContextModel,
} from "./config-adapter.ts";
import { REALTIME_DELEGATION_MESSAGE_TYPE } from "./ui.ts";

const VOICE_CONTEXT_REQUEST = "Create the voice continuity summary now.";
const VOICE_STARTUP_CONTEXT_HEADER =
	"Earlier Pi conversation, possibly summarized. Use as background; do not repeat unless relevant.";
const SUMMARIZABLE_CUSTOM_TYPES = new Set([
	REALTIME_DELEGATION_MESSAGE_TYPE,
	"codex-realtime-voice-tail",
]);
const SUMMARY_CACHE_LIMIT = 32;
const summaryCache = new Map<string, string>();

export interface RealtimeInitialMessageItem {
	type: "message";
	role: "developer" | "user" | "assistant";
	content: Array<{
		type: "input_text" | "output_text";
		text: string;
	}>;
}

export async function buildRealtimeInitialItems(args: {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	config: OpenAIProviderConfig;
	onSummarySelected?: ((summary: string) => void) | undefined;
	onSummaryStatus?: ((active: boolean) => void) | undefined;
	signal?: AbortSignal | undefined;
	sourceLeafId?: string | undefined;
	forceSummary?: boolean | undefined;
	priorVoiceHistory?: string | undefined;
}): Promise<RealtimeInitialMessageItem[] | undefined> {
	const configured = args.config.voice.contextModel;
	let selected: VoiceContextModel | undefined;
	if (configured === "current") {
		if (args.config.voice.model === "api-live-1.1") {
			const model = args.ctx.model;
			if (!model)
				throw new Error(
					"Select a Pi model for voice context, or turn voice context off.",
				);
			selected = { provider: model.provider, modelId: model.id };
		} else selected = DEFAULT_VOICE_CONTEXT_MODEL;
	} else if (configured !== null) {
		selected = configured;
	}
	const initialItems: RealtimeInitialMessageItem[] = [];
	if (selected) {
		const reasoning = args.config.voice.contextReasoning;
		const project = () =>
			projectContextBranch(
				args.pi,
				args.ctx,
				args.ctx.sessionManager.getBranch(args.sourceLeafId),
			);
		const entries = project();
		const cacheKey = voiceContextCacheKey(
			args.ctx,
			selected,
			reasoning,
			entries,
		);
		// Call-scoped history is not represented by the projected branch cache key.
		const useCache = !args.forceSummary && !args.priorVoiceHistory;
		let text = useCache ? summaryCache.get(cacheKey) : undefined;
		if (!text) {
			args.onSummaryStatus?.(true);
			try {
				const generated = await createVoiceContextSummary(
					args.pi,
					args.ctx,
					selected,
					reasoning,
					entries,
					args.priorVoiceHistory,
					args.signal,
				);
				if (generated) {
					text = generated;
					if (
						useCache &&
						cacheKey ===
							voiceContextCacheKey(args.ctx, selected, reasoning, project())
					) {
						summaryCache.set(cacheKey, text);
						while (summaryCache.size > SUMMARY_CACHE_LIMIT)
							summaryCache.delete(summaryCache.keys().next().value!);
					}
				}
			} finally {
				args.onSummaryStatus?.(false);
			}
		}
		if (text) {
			args.onSummarySelected?.(text);
			initialItems.push({
				type: "message",
				role: "developer",
				content: [
					{ type: "input_text", text: renderVoiceStartupContext(text) },
				],
			});
		}
	}
	return initialItems.length > 0 ? initialItems : undefined;
}

function renderVoiceStartupContext(summary: string): string {
	return `${VOICE_STARTUP_CONTEXT_HEADER}\n<startup_context>\n${summary}\n</startup_context>`;
}

async function createVoiceContextSummary(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	selected: VoiceContextModel,
	reasoning: OpenAIProviderConfig["voice"]["contextReasoning"],
	entries: readonly SessionEntry[],
	priorVoiceHistory: string | undefined,
	signal?: AbortSignal,
): Promise<string | undefined> {
	const request = priorVoiceHistory
		? `${priorVoiceHistory}\n\nSome spoken turns may also appear in the Pi history. Include overlapping information only once.\n\n${VOICE_CONTEXT_REQUEST}`
		: VOICE_CONTEXT_REQUEST;
	if (latestCompactionIsOpaque(entries)) {
		const nativeSummary = await trySummarizeNativeCompactionBranch(pi, {
			ctx,
			entries,
			model: { ...selected, reasoning },
			systemPrompt: VOICE_CONTEXT_SYSTEM_PROMPT,
			request,
			...(signal ? { signal } : {}),
		});
		if (nativeSummary === undefined) {
			throw new Error(
				"The selected session uses native Responses compaction, but no compatible context service is loaded",
			);
		}
		return requireNonEmptySummary(nativeSummary);
	}

	const messages = buildSessionContext([...entries]).messages;
	const conversation = serializeVoiceConversation(messages);
	if (!conversation && !priorVoiceHistory) return undefined;
	const model = ctx.modelRegistry.find(selected.provider, selected.modelId);
	if (!model?.input.includes("text")) {
		throw new Error(
			`Voice context model is unavailable: ${selected.provider}/${selected.modelId}. Choose another context model or turn voice context off in settings.`,
		);
	}
	return requireNonEmptySummary(
		await completeContextSummary({
			pi,
			ctx,
			model,
			context: {
				systemPrompt: VOICE_CONTEXT_SYSTEM_PROMPT,
				messages: [
					{
						role: "user",
						content: [
							{
								type: "text",
								text: conversation
									? `## Conversation History\n\n${conversation}\n\n${request}`
									: request,
							},
						],
						timestamp: Date.now(),
					},
				],
			},
			reasoning,
			signal,
		}),
	);
}

function serializeVoiceConversation(
	messages: ReturnType<typeof buildSessionContext>["messages"],
): string {
	const turns: string[] = [];
	for (const message of messages) {
		if (message.role === "user") {
			appendTurn(turns, "User", extractTextContent(message.content));
			continue;
		}
		if (message.role === "assistant") {
			if (message.stopReason !== "toolUse")
				appendTurn(turns, "Assistant", extractTextContent(message.content));
			continue;
		}
		if (message.role === "compactionSummary") {
			appendTurn(turns, "Conversation summary", message.summary);
			continue;
		}
		if (message.role === "branchSummary") {
			appendTurn(turns, "Branch summary", message.summary);
			continue;
		}
		if (
			message.role === "custom" &&
			SUMMARIZABLE_CUSTOM_TYPES.has(message.customType)
		)
			appendTurn(turns, "Realtime voice", extractTextContent(message.content));
	}
	return turns.join("\n\n");
}

function appendTurn(turns: string[], label: string, text: string): void {
	if (text) turns.push(`[${label}]: ${text}`);
}

function voiceContextCacheKey(
	ctx: ExtensionContext,
	model: VoiceContextModel,
	reasoning: OpenAIProviderConfig["voice"]["contextReasoning"],
	entries: readonly SessionEntry[],
): string {
	const boundary = entries.findLast(
		(entry) =>
			entry.type === "message" ||
			entry.type === "compaction" ||
			entry.type === "branch_summary" ||
			(entry.type === "custom_message" &&
				SUMMARIZABLE_CUSTOM_TYPES.has(entry.customType)),
	)?.id;
	return `${ctx.sessionManager.getSessionId()}:${boundary ?? "empty"}:${model.provider}/${model.modelId}:${reasoning}`;
}
