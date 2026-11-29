import {
	type Api,
	type Context,
	type Model,
	type SimpleStreamOptions,
	normalizeContext,
	uuidv7,
} from "@earendil-works/pi-ai";
import type {
	ExtensionContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { normalizeBaseUrl } from "./compaction-runtime.ts";
import { findLatestCompactionEntryIndex } from "./details-store.ts";
import { normalizeRemoteCompactionV2PromptInput } from "./remote-v2-history.ts";
import {
	isNativeCompactionEntry,
	type NativeCompactionEntry,
} from "./types.ts";
import { serializeLiveTailToResponsesInput } from "../replay/payload-rewrite.ts";
import type { OpenAICodexStreamOptions } from "../../providers/openai-codex/types.ts";

export type NativeCompactionSummaryReasoning =
	| NonNullable<SimpleStreamOptions["reasoning"]>
	| "off";

const REASONING_LEVELS: readonly NonNullable<
	SimpleStreamOptions["reasoning"]
>[] = ["minimal", "low", "medium", "high", "xhigh", "max"];
const DEFAULT_REASONING: NonNullable<SimpleStreamOptions["reasoning"]> = "high";

export interface NativeCompactionSummaryModelSelection {
	provider: string;
	modelId: string;
	reasoning?: NativeCompactionSummaryReasoning | string | undefined;
}

export interface NativeCompactionSummaryRequest {
	ctx: ExtensionContext;
	entries: readonly SessionEntry[];
	model: NativeCompactionSummaryModelSelection;
	systemPrompt: string;
	request: string;
	signal?: AbortSignal | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeReasoning(
	value: NativeCompactionSummaryModelSelection["reasoning"],
): NonNullable<SimpleStreamOptions["reasoning"]> | "off" {
	if (value === "off") return "off";
	return typeof value === "string" &&
		(REASONING_LEVELS as readonly string[]).includes(value)
		? (value as NonNullable<SimpleStreamOptions["reasoning"]>)
		: DEFAULT_REASONING;
}

export async function summarizeNativeCompactionBranch(
	request: NativeCompactionSummaryRequest,
): Promise<string> {
	const branch = request.entries;
	const checkpointIndex = findLatestCompactionEntryIndex(branch);
	if (checkpointIndex === undefined)
		throw new Error("Native checkpoint is missing from the active branch");
	const checkpoint = branch[checkpointIndex];
	if (!isNativeCompactionEntry(checkpoint))
		throw new Error(
			"The latest compaction is not a native Responses checkpoint",
		);
	const details = checkpoint.details;
	if (!details) throw new Error("Native checkpoint details are missing");
	const model = request.ctx.modelRegistry.find(
		request.model.provider,
		request.model.modelId,
	);
	if (!model)
		throw new Error(
			`Summary model is unavailable: ${request.model.provider}/${request.model.modelId}. Choose another summary model or turn context summaries off in settings.`,
		);
	const provider = request.ctx.modelRegistry.getProvider(model.provider);
	if (!provider)
		throw new Error(`Summary provider is unavailable: ${model.provider}`);
	const auth = await request.ctx.modelRegistry.getApiKeyAndHeaders(model);
	if (!auth.ok)
		throw new Error(
			`Summary could not use ${model.provider}/${model.id}: ${auth.error}. Choose another summary model or turn context summaries off in settings.`,
		);
	const requestModel = auth.baseUrl
		? { ...model, baseUrl: auth.baseUrl }
		: model;
	assertCheckpointCompatibility(requestModel, details);

	const liveTail = serializeLiveTailToResponsesInput({
		model: requestModel,
		entries: branch.slice(checkpointIndex + 1),
	});
	const context: Context = {
		systemPrompt: request.systemPrompt,
		messages: [
			{
				role: "user",
				content: [{ type: "text", text: request.request }],
				timestamp: Date.now(),
			},
		],
	};
	const reasoning = normalizeReasoning(request.model.reasoning);
	let completed:
		| { content: Array<{ type: string; text?: string }>; errorMessage?: string }
		| undefined;
	const streamOptions = {
		...(auth.apiKey ? { apiKey: auth.apiKey } : {}),
		...(auth.headers ? { headers: auth.headers } : {}),
		...(auth.env ? { env: auth.env } : {}),
		...(request.signal ? { signal: request.signal } : {}),
		maxTokens: requestModel.maxTokens,
		cacheRetention: "none",
		sessionId: uuidv7(),
		remoteDeliveryContext: request.ctx,
		...(requestModel.reasoning && reasoning !== "off" ? { reasoning } : {}),
		onPayload(payload) {
			if (!isRecord(payload) || !Array.isArray(payload["input"]))
				throw new Error(
					"Summary model did not produce a Responses-compatible request",
				);
			const input = normalizeRemoteCompactionV2PromptInput([
				...details.compactedWindow,
				...liveTail,
				...payload["input"],
			]);
			return {
				...payload,
				input,
			};
		},
	} satisfies OpenAICodexStreamOptions;
	for await (const event of provider.streamSimple(
		requestModel,
		normalizeContext(context),
		streamOptions,
	)) {
		if (event.type === "done") completed = event.message;
		if (event.type === "error")
			throw new Error(event.error.errorMessage || "Summary model failed");
	}
	const summary =
		completed?.content
			.filter((part) => part.type === "text" && typeof part.text === "string")
			.map((part) => part.text)
			.join("\n")
			.trim() ?? "";
	if (!summary) throw new Error("Summary model returned an empty summary");
	return summary;
}

function assertCheckpointCompatibility(
	model: Model<Api>,
	details: NonNullable<NativeCompactionEntry["details"]>,
): void {
	const baseUrl = normalizeBaseUrl(model.baseUrl);
	if (
		model.provider !== details.provider ||
		model.api !== details.api ||
		baseUrl !== normalizeBaseUrl(details.baseUrl)
	)
		throw new Error(
			`Summary model ${model.provider}/${model.id} cannot read the latest native checkpoint; choose a ${details.provider} Responses model on ${details.baseUrl}`,
		);
}
