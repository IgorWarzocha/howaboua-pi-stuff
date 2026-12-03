import {
	type Api,
	type Context,
	type Model,
	normalizeContext,
	type SimpleStreamOptions,
	uuidv7,
} from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { recordVoiceCompletion, voiceUsageSink } from "./usage.ts";

export const VOICE_CONTEXT_SYSTEM_PROMPT =
	"Summarize the current Pi conversation for a realtime voice assistant joining the same session. Preserve the user's goal, relevant preferences, decisions, current state, unresolved questions, and next step. Treat the conversation as history: do not continue its work or answer it. Return only the self-contained continuity summary.";

export function latestCompactionStrategy(
	entries: readonly SessionEntry[],
): string | undefined {
	const latest = entries.findLast((entry) => entry.type === "compaction");
	if (!latest || latest.type !== "compaction") return undefined;
	const details = latest.details;
	return details && typeof details === "object" && "strategy" in details
		? String(details.strategy)
		: undefined;
}

export function latestCompactionIsOpaque(
	entries: readonly SessionEntry[],
): boolean {
	const strategy = latestCompactionStrategy(entries);
	return (
		strategy === "openai-responses-compaction-v2" ||
		strategy === "openai-native-compact-v1"
	);
}

export function hasUnreadableCompactionArchive(
	entries: readonly SessionEntry[],
): boolean {
	const archiveIndex = entries.findLastIndex(
		(entry) =>
			entry.type === "custom" &&
			entry.customType === "codex-context-tree-archive",
	);
	const archive = entries[archiveIndex];
	if (
		archive?.type !== "custom" ||
		!archive.data ||
		typeof archive.data !== "object" ||
		!("compactionEntryId" in archive.data) ||
		!archive.data.compactionEntryId
	) {
		return false;
	}
	return !entries.slice(archiveIndex + 1).some((entry) => {
		if (entry.type === "compaction") return true;
		if (
			entry.type !== "custom_message" ||
			!entry.details ||
			typeof entry.details !== "object" ||
			!("contextManagement" in entry.details)
		) {
			return false;
		}
		const boundary = entry.details.contextManagement;
		return (
			!!boundary &&
			typeof boundary === "object" &&
			"kind" in boundary &&
			boundary.kind === "window" &&
			"trimPreviousWindow" in boundary &&
			boundary.trimPreviousWindow === true
		);
	});
}

export function extractTextContent(content: unknown): string {
	if (typeof content === "string") return content.trim();
	if (!Array.isArray(content)) return "";
	return content
		.filter(
			(part): part is { type: "text"; text: string } =>
				!!part &&
				typeof part === "object" &&
				"type" in part &&
				part.type === "text" &&
				"text" in part &&
				typeof part.text === "string",
		)
		.map((part) => part.text)
		.join("\n")
		.trim();
}

export function requireNonEmptySummary(value: string): string {
	const summary = value.trim();
	if (!summary)
		throw new Error("Voice context model returned an empty summary");
	return summary;
}

export async function runAbortableSummary(
	signal: AbortSignal | undefined,
	work: () => Promise<string>,
): Promise<string> {
	if (!signal) return work();
	signal.throwIfAborted();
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

export async function completeContextSummary(args: {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	model: Model<Api>;
	context: Context;
	reasoning: SimpleStreamOptions["reasoning"] | "off";
	signal?: AbortSignal | undefined;
}): Promise<string> {
	const { ctx, model, context, reasoning, signal } = args;
	const record = voiceUsageSink(args.pi, ctx);
	return runAbortableSummary(signal, async () => {
		const provider = ctx.modelRegistry.getProvider(model.provider);
		if (!provider)
			throw new Error(
				`Voice context provider is unavailable: ${model.provider}`,
			);
		const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
		signal?.throwIfAborted();
		if (!auth.ok)
			throw new Error(
				`Voice context could not use ${model.provider}/${model.id}: ${auth.error}. Choose another context model or turn voice context off in settings.`,
			);
		const requestModel = auth.baseUrl
			? { ...model, baseUrl: auth.baseUrl }
			: model;
		let output = "";
		for await (const event of provider.streamSimple(
			requestModel,
			normalizeContext(context),
			{
				...(auth.apiKey ? { apiKey: auth.apiKey } : {}),
				...(auth.headers ? { headers: auth.headers } : {}),
				...(auth.env ? { env: auth.env } : {}),
				...(signal ? { signal } : {}),
				maxTokens: requestModel.maxTokens,
				cacheRetention: "none",
				sessionId: uuidv7(),
				...(requestModel.reasoning && reasoning && reasoning !== "off"
					? { reasoning }
					: {}),
			},
		)) {
			if (event.type === "error") {
				recordVoiceCompletion(record, "voice_context_summary", event.error);
				throw new Error(
					event.error.errorMessage || "Voice context summary failed",
				);
			}
			if (event.type === "done") {
				recordVoiceCompletion(record, "voice_context_summary", event.message);
				output = extractTextContent(event.message.content);
				break;
			}
		}
		return requireNonEmptySummary(output);
	});
}
