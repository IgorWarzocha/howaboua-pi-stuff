import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
	arr,
	compile,
	lit,
	obj,
	opt,
	str,
	union,
	type Static,
} from "@earendil-works/pi-schema";
import { boundedCodeModeContent } from "./tool-result.ts";
import type { RuntimeResponse } from "./types.ts";
import { canDeliverProtectedOutput } from "./protected-output.ts";
import { REMOTE_DELIVERY_MESSAGE } from "./protected-delivery-protocol.ts";

// The toolkit only writes v2. The provider reads both versions from history.
const SCHEMA = obj({
	protocol: lit(2),
	origin: lit("host"),
	id: str({
		pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",
	}),
	sourceCallId: str({ minLength: 1 }),
	originalExecCallId: str({ minLength: 1 }),
	cellId: str({ minLength: 1 }),
	scope: str({ minLength: 1 }),
	status: union([lit("yielded"), lit("result"), lit("terminated")]),
	errorText: opt(str()),
	outputs: arr(
		obj({
			resultId: str({ minLength: 1 }),
			name: str({ minLength: 1 }),
			encryptedOutput: str({ minLength: 1 }),
		}),
		{ maxItems: 32 },
	),
	imageNotice: opt(str()),
	images: arr(
		obj({
			type: lit("image"),
			mimeType: str(),
			data: str(),
			detail: opt(union([lit("auto"), lit("high"), lit("original")])),
		}),
		{ maxItems: 4 },
	),
});
const deliverySchema = compile(SCHEMA);
type RemoteDelivery = Static<typeof SCHEMA>;

function validateCapturedDelivery(input: unknown): RemoteDelivery {
	if (
		!deliverySchema.check(input) ||
		Buffer.byteLength(JSON.stringify(input), "utf8") > 32 * 1024 * 1024 ||
		!input.outputs.length ||
		new Set(input.outputs.map((output) => output.resultId)).size !==
			input.outputs.length ||
		input.images.reduce((sum, image) => sum + image.data.length, 0) >
			16 * 1024 * 1024
	)
		throw new Error("Invalid persisted Remote delivery");
	return input;
}

export function appendRemoteDelivery(
	pi: ExtensionAPI,
	response: RuntimeResponse,
	sourceCallId: string,
	scope: string,
	ctx: ExtensionContext,
): string {
	if (!canDeliverProtectedOutput(pi, ctx))
		throw new Error(
			"Protected result delivery is unavailable; do not retry the operation before checking its result",
		);
	if (
		!response.originalExecCallId ||
		!ctx.sessionManager
			.buildSessionProjection()
			.messages.some(
				(message) =>
					message.role === "assistant" &&
					message.content.some(
						(part) =>
							part.type === "toolCall" &&
							part.name === "exec" &&
							part.id === response.originalExecCallId,
					),
			)
	)
		throw new Error(
			"Protected result cannot be delivered because its original exec was removed",
		);
	const content = boundedCodeModeContent(
		response.contentItems.filter((item) => item.type === "input_image"),
	);
	let details: RemoteDelivery;
	try {
		details = validateCapturedDelivery({
			protocol: 2,
			origin: "host",
			id: crypto.randomUUID(),
			sourceCallId,
			originalExecCallId: response.originalExecCallId,
			cellId: response.cellId,
			scope,
			status: response.kind,
			outputs: response.opaqueOutputs ?? [],
			images: content.filter((item) => item.type === "image"),
			...(content.some((item) => item.type === "text")
				? {
						imageNotice: content
							.filter((item) => item.type === "text")
							.map((item) => item.text)
							.join("\n"),
					}
				: {}),
			...(response.kind === "result" && response.errorText
				? { errorText: response.errorText }
				: {}),
		});
	} catch {
		throw new Error("Protected result delivery exceeded its bounds");
	}
	// Pi flushes this new host record after the current batch's real tool results.
	pi.sendMessage(
		{
			customType: REMOTE_DELIVERY_MESSAGE,
			content: "Remote results",
			display: false,
			details,
		},
		{ triggerTurn: false },
	);
	return details.id;
}
