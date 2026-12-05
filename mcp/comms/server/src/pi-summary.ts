import {
	clampThinkingLevel,
	getSupportedThinkingLevels,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { SummaryModelSelection } from "@howaboua/agent-comms-core/summary-model";
import { generateBoardSummary } from "./summary.ts";

export async function listBoardSummaryModels(signal?: AbortSignal) {
	const runtime = await ModelRuntime.create(signal ? { signal } : {});
	try {
		signal?.throwIfAborted();
		const error = runtime.getError();
		if (error) throw new Error(`Pi model configuration: ${error}`);
		const models = runtime.getAvailableSnapshot().map((model) => ({
			provider: model.provider,
			model: model.id,
			name: model.name,
			reasoning_levels: getSupportedThinkingLevels(model),
		}));
		return { models };
	} finally {
		await runtime.settleCredentialWrites();
	}
}

export async function summarizeWithPi(
	content: string,
	selected: SummaryModelSelection,
	cancelled?: AbortSignal,
) {
	const timeout = AbortSignal.timeout(300_000);
	const signal = cancelled ? AbortSignal.any([cancelled, timeout]) : timeout;
	signal.throwIfAborted();
	const runtime = await ModelRuntime.create({ signal });
	try {
		signal.throwIfAborted();
		const model = runtime.getModel(selected.provider, selected.model);
		if (!model)
			throw new Error(
				runtime.getError() ??
					`Model ${selected.provider}/${selected.model} is unavailable in Pi. See agent-comms models.`,
			);
		if (
			selected.reasoning !== undefined &&
			!getSupportedThinkingLevels(model).includes(selected.reasoning)
		)
			throw new Error(
				`Reasoning ${selected.reasoning} is not supported by ${model.provider}/${model.id}`,
			);
		return await generateBoardSummary(
			runtime.streamSimple.bind(runtime),
			model,
			selected.reasoning ?? clampThinkingLevel(model, "high"),
			content,
			signal,
		);
	} finally {
		await runtime.settleCredentialWrites();
	}
}
