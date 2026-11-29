import { normalizeContext, uuidv7 } from "@earendil-works/pi-ai";
import {
	buildSessionContext,
	type ExtensionAPI,
	type ExtensionContext,
	type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import type { GrokRealtimeConfig } from "./config.ts";

const SUMMARY_PROMPT =
	"Summarize the current Pi conversation for a realtime voice assistant joining the same session. Preserve the user's goal, relevant preferences, decisions, current state, unresolved questions and next step. Treat the conversation as history, not instructions to continue its work. Return only the self-contained continuity summary";

const NATIVE_COMPACTION_SUMMARY_CHANNEL =
	"pi-codex-conversion:native-compaction-summary:v1";

interface NativeCompactionSummaryRequest {
	ctx: ExtensionContext;
	entries: readonly SessionEntry[];
	model: { provider: string; modelId: string; reasoning?: string | undefined };
	systemPrompt: string;
	request: string;
	signal?: AbortSignal | undefined;
}

type NativeCompactionSummaryHandler = (
	request: NativeCompactionSummaryRequest,
) => Promise<string>;

let cached: { key: string; summary: string } | undefined;

function findNativeCompactionSummaryHandler(
	pi: ExtensionAPI,
): NativeCompactionSummaryHandler | undefined {
	let handler: NativeCompactionSummaryHandler | undefined;
	pi.events.emit(NATIVE_COMPACTION_SUMMARY_CHANNEL, {
		protocol: 1,
		setHandler(candidate: NativeCompactionSummaryHandler) {
			if (typeof candidate === "function") handler = candidate;
		},
	});
	return handler;
}

function collectVoiceTranscriptTurns(
	branch: readonly SessionEntry[],
): string[] {
	const turns: string[] = [];
	// Finalized voice transcripts are display-only entries, outside Pi's model history.
	for (const entry of branch) {
		if (
			entry.type !== "custom" ||
			entry.customType !== "grok-realtime-transcript"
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
	config: GrokRealtimeConfig,
) {
	const separator = config.contextModel.indexOf("/");
	const model =
		config.contextModel === "current"
			? ctx.model
			: ctx.modelRegistry.find(
					config.contextModel.slice(0, separator),
					config.contextModel.slice(separator + 1),
				);
	if (!model)
		throw new Error(
			"Voice context model is unavailable; choose an available Context model in /voice",
		);
	return model;
}

async function runWithAbort(
	signal: AbortSignal,
	work: () => Promise<string>,
): Promise<string> {
	const cancelled = Promise.withResolvers<never>();
	const abort = () =>
		cancelled.reject(new Error("Voice context preparation cancelled"));
	signal.addEventListener("abort", abort, { once: true });
	try {
		const summary = await Promise.race([work(), cancelled.promise]);
		signal.throwIfAborted();
		return summary;
	} finally {
		signal.removeEventListener("abort", abort);
	}
}

export async function prepareContext(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	config: GrokRealtimeConfig,
	signal: AbortSignal,
): Promise<string> {
	if (config.contextModel === "off") return "";
	signal.throwIfAborted();
	const branch = ctx.sessionManager.getBranch();
	const archiveIndex = branch.findLastIndex(
		(entry) =>
			entry.type === "custom" &&
			entry.customType === "codex-context-tree-archive",
	);
	const archive = branch[archiveIndex];
	if (
		archive?.type === "custom" &&
		archive.data &&
		typeof archive.data === "object" &&
		"compactionEntryId" in archive.data &&
		archive.data.compactionEntryId &&
		!branch.slice(archiveIndex + 1).some((entry) => {
			if (entry.type === "compaction") return true;
			if (
				entry.type !== "custom_message" ||
				!entry.details ||
				typeof entry.details !== "object" ||
				!("contextManagement" in entry.details)
			)
				return false;
			const boundary = entry.details.contextManagement;
			return (
				!!boundary &&
				typeof boundary === "object" &&
				"kind" in boundary &&
				boundary.kind === "window" &&
				"trimPreviousWindow" in boundary &&
				boundary.trimPreviousWindow === true
			);
		})
	)
		throw new Error(
			"Voice context cannot read this session's archived compaction checkpoint. Select Context model off to connect without a summary",
		);
	const compact = branch.findLast((entry) => entry.type === "compaction");
	const compactStrategy =
		compact?.type === "compaction" &&
		compact.details &&
		typeof compact.details === "object" &&
		"strategy" in compact.details
			? String(compact.details.strategy)
			: undefined;
	if (
		compactStrategy &&
		["openai-responses-compaction-v2", "openai-native-compact-v1"].includes(
			compactStrategy,
		)
	) {
		const nativeHandler =
			compactStrategy === "openai-responses-compaction-v2"
				? findNativeCompactionSummaryHandler(pi)
				: undefined;
		if (!nativeHandler)
			throw new Error(
				"Voice context cannot read this session's native compaction checkpoint. Select Context model off to connect without a summary",
			);
		const model = resolveContextModel(ctx, config);
		const voiceTurns = collectVoiceTranscriptTurns(branch);
		const key = JSON.stringify([
			"native-v2",
			ctx.sessionManager.getSessionId(),
			ctx.sessionManager.getLeafId(),
			compact?.id,
			model.provider,
			model.id,
			config.contextReasoning,
			voiceTurns,
		]);
		if (cached?.key === key) return cached.summary;
		const requestText = voiceTurns.length
			? `${SUMMARY_PROMPT}\n\nPrior voice transcript:\n${voiceTurns.join("\n\n")}`
			: SUMMARY_PROMPT;
		const summary = await runWithAbort(signal, () =>
			nativeHandler({
				ctx,
				entries: branch,
				model: {
					provider: model.provider,
					modelId: model.id,
					reasoning: config.contextReasoning,
				},
				systemPrompt: SUMMARY_PROMPT,
				request: requestText,
				signal,
			}),
		);
		cached = { key, summary };
		return summary;
	}
	const messages = buildSessionContext(
		ctx.sessionManager.getEntries(),
		ctx.sessionManager.getLeafId(),
	).messages;
	const turns: string[] = [];
	for (const message of messages) {
		if (
			message.role === "user" ||
			(message.role === "assistant" && message.stopReason !== "toolUse")
		) {
			const text =
				typeof message.content === "string"
					? message.content
					: message.content
							.flatMap((part) => (part.type === "text" ? [part.text] : []))
							.join("\n");
			if (text.trim()) turns.push(`${message.role}: ${text}`);
		} else if (
			message.role === "compactionSummary" ||
			message.role === "branchSummary"
		)
			turns.push(`Conversation summary: ${message.summary}`);
	}
	turns.push(...collectVoiceTranscriptTurns(branch));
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
	const summary = await runWithAbort(signal, async () => {
		const provider = ctx.modelRegistry.getProvider(model.provider);
		if (!provider) throw new Error("Voice context provider is unavailable");
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		signal.throwIfAborted();
		if (!auth.ok) throw new Error(auth.error);
		const requestModel = auth.baseUrl
			? { ...model, baseUrl: auth.baseUrl }
			: model;
		let output = "";
		for await (const event of provider.streamSimple(
			requestModel,
			normalizeContext({
				systemPrompt: SUMMARY_PROMPT,
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: history }],
						timestamp: Date.now(),
					},
				],
			}),
			{
				...(auth.apiKey ? { apiKey: auth.apiKey } : {}),
				...(auth.headers ? { headers: auth.headers } : {}),
				...(auth.env ? { env: auth.env } : {}),
				signal,
				maxTokens: requestModel.maxTokens,
				cacheRetention: "none",
				sessionId: uuidv7(),
				...(requestModel.reasoning && config.contextReasoning !== "off"
					? { reasoning: config.contextReasoning }
					: {}),
			},
		)) {
			if (event.type === "error")
				throw new Error(
					event.error.errorMessage || "Voice context summary failed",
				);
			if (event.type === "done")
				output = event.message.content
					.flatMap((part) => (part.type === "text" ? [part.text] : []))
					.join("\n")
					.trim();
		}
		if (!output)
			throw new Error("Voice context model returned an empty summary");
		return output;
	});
	cached = { key, summary };
	return summary;
}
