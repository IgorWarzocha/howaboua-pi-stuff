import {
	registerSessionResourceCleanup,
	type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { resizeImage } from "@earendil-works/pi-coding-agent";
import {
	clearResponsesLiteImageCache,
	prepareResponsesLiteConversationInput as prepareConversationInput,
	prepareResponsesLiteRequestImages as prepareRequestImages,
	type ResponsesLiteCompatibleBody,
} from "@howaboua/pi-codex-wire/lite";
export {
	RESPONSES_LITE_HEADER,
	isResponsesLiteRequest,
	applyResponsesLiteRequest,
	namespaceExistingResponsesLiteRequest,
	applyResponsesLiteWebSocketMetadata,
	type ResponsesLiteCompatibleBody,
} from "@howaboua/pi-codex-wire/lite";

registerSessionResourceCleanup(clearResponsesLiteImageCache);

export function prepareResponsesLiteConversationInput(
	input: readonly unknown[],
	sessionId?: string,
): Promise<unknown[]> {
	return prepareConversationInput(input, resizeImage, sessionId);
}

export function prepareResponsesLiteRequestImages<
	TBody extends ResponsesLiteCompatibleBody,
>(body: TBody, sessionId?: string): Promise<TBody> {
	return prepareRequestImages(body, resizeImage, sessionId);
}

export function responsesLiteImageCacheSessionId(
	options?: Pick<SimpleStreamOptions, "cacheRetention" | "sessionId">,
): string | undefined {
	return options?.cacheRetention === "none" ? undefined : options?.sessionId;
}
