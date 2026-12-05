import type { JsonRepresentation, JsonValue } from "@earendil-works/pi-ai";
import {
	defineTool,
	type ModelRegistry,
} from "@earendil-works/pi-coding-agent";
import {
	arr,
	bool,
	compile,
	lit,
	map,
	nul,
	num,
	obj,
	opt,
	recursive,
	str,
	union,
	type Static,
} from "@earendil-works/pi-schema";

const jsonValue = recursive<JsonValue>("model-state", (self) =>
	union([nul(), bool(), num(), str(), arr(self), map(self)]),
);
const imageBlock = obj({ type: lit("image"), mimeType: str(), data: str() });
const textBlock = obj({ type: lit("text"), text: str() });
const question = union([
	obj({
		type: lit("choice"),
		instructions: str(),
		criteria: { ...map(str()), minProperties: 1 },
	}),
	obj({
		type: lit("score"),
		instructions: str(),
		criteria: arr(str(), { minItems: 1 }),
	}),
	obj({
		type: lit("bool"),
		instructions: str(),
		criteria: obj({ true: str(), false: str() }),
	}),
]);
const modelId = str({
	pattern: "^[^/\\s]+/\\S+$",
	description: "Exact provider/id",
});
const classify = obj({
	action: lit("classify"),
	model: modelId,
	state: map(jsonValue),
	questions: { ...map(question), minProperties: 1 },
	images: opt(
		arr(imageBlock, { description: "Only for classifiers with image input" }),
	),
});
const generateImages = obj({
	action: lit("generate_images"),
	model: modelId,
	input: arr(union([textBlock, imageBlock]), { minItems: 1 }),
	aspectRatio: opt(
		str({ pattern: "\\S", description: 'Model-dependent, e.g. "16:9"' }),
	),
	size: opt(str({ pattern: "\\S", description: 'Model-dependent, e.g. "2K"' })),
});
const parameters = union([obj({}), classify, generateImages]);
const request = compile(parameters);

export const modelsTool = defineTool({
	name: "models",
	label: "Models",
	description:
		"Classify inputs and generate images; tools.models({}) shows arguments and available models",
	defaultActive: false,
	parameters,
	prepareArguments(input) {
		if (!request.check(input))
			throw new Error(
				"Invalid models arguments. Call tools.models({}) for the exact arguments and available models.",
			);
		return input;
	},
	async execute(_id, args: Static<typeof parameters>, signal, _update, ctx) {
		signal?.throwIfAborted();
		const registry = ctx.modelRegistry;
		if (!("action" in args)) {
			const details = await discover(registry, signal);
			return {
				content: [{ type: "text", text: JSON.stringify(details) }],
				details: {},
				structuredContent: details,
			};
		}
		const options = {
			...(signal ? { signal } : {}),
			sessionId: ctx.sessionManager.getSessionId(),
		};
		const result =
			args.action === "classify"
				? await registry.classify(
						resolveModel(registry, "classifier", args.model),
						{
							state: args.state,
							questions: args.questions,
							...(args.images ? { images: args.images } : {}),
						},
						options,
					)
				: await registry.generateImages(
						resolveModel(registry, "image", args.model),
						{ input: args.input },
						{
							...options,
							...(args.aspectRatio === undefined
								? {}
								: { aspectRatio: args.aspectRatio }),
							...(args.size === undefined ? {} : { size: args.size }),
						},
					);
		const isError = result.stopReason !== "stop";
		const text = isError
			? result.errorMessage ||
				(result.stopReason === "aborted"
					? "Model request cancelled"
					: "Model request failed")
			: "answers" in result
				? "Classification complete"
				: "Image generation complete";
		// An error result can still carry billable usage; Pi's nested recorder owns it.
		const structuredContent: JsonRepresentation<typeof result> = result;
		return {
			content: [{ type: "text", text }],
			details: {},
			...(isError ? {} : { structuredContent }),
			...(isError ? { isError: true } : {}),
			...(result.usage ? { usage: result.usage } : {}),
		};
	},
});

async function discover(registry: ModelRegistry, signal?: AbortSignal) {
	const options = signal ? { signal } : undefined;
	const [classifiers, images] = await Promise.all([
		registry.getAvailableOfType("classifier", undefined, options),
		registry.getAvailableOfType("image", undefined, options),
	]);
	const modelIds = (models: readonly { provider: string; id: string }[]) =>
		[...new Set(models.map(({ provider, id }) => provider + "/" + id))].sort();
	return {
		classify: {
			arguments:
				'{ action: "classify", model: string, state: JSON object, questions: Record<string, Question>, images?: Image[] }',
			models: modelIds(classifiers),
		},
		generate_images: {
			arguments:
				'{ action: "generate_images", model: string, input: (Text | Image)[], aspectRatio?: string, size?: string }',
			models: modelIds(images),
		},
		Question: [
			'{ type: "choice", instructions: string, criteria: Record<string, string> }',
			'{ type: "score", instructions: string, criteria: string[] }',
			'{ type: "bool", instructions: string, criteria: { true: string, false: string } }',
		],
		Text: '{ type: "text", text: string }',
		Image: '{ type: "image", mimeType: string, data: base64 string }',
		notes:
			"Use the exact provider/id. Supply at least one question and at least one criterion for choice or score. Image input, aspectRatio (e.g. 16:9), and size (e.g. 2K) depend on the model. Image generation needs at least one input block.",
	};
}

function resolveModel<T extends "classifier" | "image">(
	registry: ModelRegistry,
	type: T,
	id: string,
) {
	const separator = id.indexOf("/");
	const model = registry.getModelOfType(
		type,
		id.slice(0, separator),
		id.slice(separator + 1),
	);
	if (!model)
		throw new Error(
			"Unknown " +
				type +
				" model " +
				JSON.stringify(id) +
				". Call tools.models({}) for available models.",
		);
	return model;
}
