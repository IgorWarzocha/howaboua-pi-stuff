import {
	buildSessionContext,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { parseModelReference } from "../config/model-reference.ts";
import {
	completeContextSummary,
	extractTextContent,
	hasUnreadableCompactionArchive,
	latestCompactionStrategy,
	requireNonEmptySummary,
	runAbortableSummary,
	VOICE_CONTEXT_SYSTEM_PROMPT,
} from "./context-summary.ts";
import {
	projectContextBranch,
	trySummarizeNativeCompactionBranch,
} from "./pcc-bridges.ts";

interface ContextSummaryConfig {
	contextModel: string;
	contextReasoning: Parameters<typeof completeContextSummary>[0]["reasoning"];
}

let cached: { key: string; summary: string } | undefined;

function collectVoiceTranscriptTurns(
	branch: readonly SessionEntry[],
): string[] {
	const turns: string[] = [];
	// Finalized voice transcripts are display-only entries, outside Pi's model history.
	for (const entry of branch) {
		if (
			entry.type !== "custom" ||
			!["grok-realtime-transcript", "voice-pcm-transcript"].includes(
				entry.customType,
			)
		)
			continue;
		const data = entry.data;
		if (
			data &&
			typeof data === "object" &&
			"role" in data &&
			"text" in data &&
			typeof data.text === "string" &&
			(data.role === "user" || data.role === "assistant")
		) {
			const time = new Date(entry.timestamp);
			const timestamp = Number.isFinite(time.getTime())
				? `${time.toISOString().slice(0, 16)}Z`
				: entry.timestamp;
			turns.push(`Prior voice ${data.role} (${timestamp}): ${data.text}`);
		}
	}
	return turns;
}

function resolveContextModel(
	ctx: ExtensionContext,
	config: ContextSummaryConfig,
) {
	const selected = parseModelReference(config.contextModel);
	const model =
		config.contextModel === "current"
			? ctx.model
			: selected && ctx.modelRegistry.find(selected.provider, selected.modelId);
	if (!model?.input.includes("text"))
		throw new Error(
			`Voice context model is unavailable: ${config.contextModel}. Choose a text model in /live-voice or turn context off.`,
		);
	return model;
}

export async function prepareContext(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	config: ContextSummaryConfig,
	signal: AbortSignal,
): Promise<string> {
	if (config.contextModel === "off") return "";
	signal.throwIfAborted();
	const rawBranch = ctx.sessionManager.getBranch();
	const branch = projectContextBranch(pi, ctx, rawBranch);
	if (hasUnreadableCompactionArchive(branch)) {
		throw new Error(
			"Voice context cannot read this session's archived compaction checkpoint. Select Context model off to connect without a summary",
		);
	}
	const compactStrategy = latestCompactionStrategy(branch);
	if (
		compactStrategy === "openai-responses-compaction-v2" ||
		compactStrategy === "openai-native-compact-v1"
	) {
		if (compactStrategy !== "openai-responses-compaction-v2") {
			throw new Error(
				"Voice context cannot read this session's native compaction checkpoint. Select Context model off to connect without a summary",
			);
		}
		const compact = branch.findLast((entry) => entry.type === "compaction");
		const model = resolveContextModel(ctx, config);
		const voiceTurns = collectVoiceTranscriptTurns(rawBranch);
		const key = JSON.stringify([
			"native-v2",
			ctx.sessionManager.getSessionId(),
			branch.findLast((entry) => entry.type !== "usage")?.id,
			compact?.id,
			model.provider,
			model.id,
			config.contextReasoning,
			voiceTurns,
		]);
		if (cached?.key === key) return cached.summary;
		const requestText = voiceTurns.length
			? `${VOICE_CONTEXT_SYSTEM_PROMPT}\n\nPrior voice transcript:\n${voiceTurns.join("\n\n")}`
			: VOICE_CONTEXT_SYSTEM_PROMPT;
		const summary = await runAbortableSummary(signal, async () => {
			const result = await trySummarizeNativeCompactionBranch(pi, {
				ctx,
				entries: branch,
				model: {
					provider: model.provider,
					modelId: model.id,
					reasoning: config.contextReasoning,
				},
				systemPrompt: VOICE_CONTEXT_SYSTEM_PROMPT,
				request: requestText,
				signal,
			});
			if (result === undefined) {
				throw new Error(
					"Voice context cannot read this session's native compaction checkpoint. Select Context model off to connect without a summary",
				);
			}
			return requireNonEmptySummary(result);
		});
		cached = { key, summary };
		return summary;
	}
	const messages = buildSessionContext([...branch]).messages;
	const turns: string[] = [];
	for (const message of messages) {
		if (
			message.role === "user" ||
			(message.role === "assistant" && message.stopReason !== "toolUse")
		) {
			const text = extractTextContent(message.content);
			if (text) turns.push(`${message.role}: ${text}`);
		} else if (
			message.role === "compactionSummary" ||
			message.role === "branchSummary"
		)
			turns.push(`Conversation summary: ${message.summary}`);
	}
	turns.push(...collectVoiceTranscriptTurns(rawBranch));
	if (!turns.length) return "";
	const model = resolveContextModel(ctx, config);
	const history = turns.join("\n\n");
	const key = JSON.stringify([
		ctx.sessionManager.getSessionId(),
		model.provider,
		model.id,
		config.contextReasoning,
		history,
	]);
	if (cached?.key === key) return cached.summary;
	const summary = await completeContextSummary({
		pi,
		ctx,
		model,
		context: {
			systemPrompt: VOICE_CONTEXT_SYSTEM_PROMPT,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: history }],
					timestamp: Date.now(),
				},
			],
		},
		reasoning: config.contextReasoning,
		signal,
	});
	cached = { key, summary };
	return summary;
}
