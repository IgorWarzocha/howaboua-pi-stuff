import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ProviderConfig } from "./activation/config.ts";
import { getModelScopeOverride } from "./activation/model-scope.ts";
import {
	isCodexTransportModel,
	prefersResponsesVerbosityOverride,
} from "./model-identity.ts";
import {
	isGpt6ModelId,
	supportsResponsesLiteModel,
} from "../providers/openai-codex/responses-lite-model.ts";

type Model = ExtensionContext["model"];
export type ResponsesFormat = "responses" | "responses-lite";

export function isConfiguredResponsesModel(
	model: Model,
	config: ProviderConfig,
): boolean {
	return (
		!!model &&
		(model.api === "openai-responses" ||
			model.api === "openai-codex-responses") &&
		getModelScopeOverride(config.scope.modelOverrides, model) === true
	);
}

export function nativeCompactionConfigured(
	compaction: ProviderConfig["compaction"] | undefined,
): boolean {
	return compaction !== undefined && compaction.method !== "pi";
}

export function resolveProviderPolicy(
	{ model }: Pick<ExtensionContext, "model">,
	config: ProviderConfig,
) {
	const codexTransport = isCodexTransportModel(model);
	const configuredResponsesModel = isConfiguredResponsesModel(model, config);
	const codexOrConfiguredResponses = codexTransport || configuredResponsesModel;
	const id = model?.id.split("/").at(-1);
	const responsesLite = codexTransport
		? supportsResponsesLiteModel(id)
		: model?.api === "openai-responses" &&
			configuredResponsesModel &&
			config.openai.proxyResponsesLite &&
			(isGpt6ModelId(id) ||
				/^gpt-5\.6(?:-(?:luna|terra|sol))?$/i.test(id ?? ""));
	const developerMessages =
		codexTransport ||
		model?.api === "openai-responses" ||
		model?.api === "azure-openai-responses";
	const modelOverride = model
		? getModelScopeOverride(config.scope.modelOverrides, model)
		: undefined;
	const verbosityScope = config.openai.verbosityScope;
	const verbosityOverride =
		codexTransport ||
		(!!model &&
			developerMessages &&
			(modelOverride ??
				(verbosityScope === "all" ||
					(verbosityScope === "automatic" &&
						prefersResponsesVerbosityOverride(model)))));
	const serviceTierOverride =
		codexTransport || (developerMessages && modelOverride === true);
	const responsesFormat: ResponsesFormat | undefined = developerMessages
		? responsesLite
			? "responses-lite"
			: "responses"
		: undefined;
	return {
		codexTransport,
		configuredResponsesModel,
		codexOrConfiguredResponses,
		developerMessages,
		verbosityOverride,
		serviceTierOverride,
		nativeCompaction:
			codexOrConfiguredResponses &&
			nativeCompactionConfigured(config.compaction),
		nativeReplay: codexOrConfiguredResponses,
		responsesFormat,
	};
}
