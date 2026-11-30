import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Api, Model } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	ResponsesInputCarriers,
	toResponsesDeveloperItem,
} from "@howaboua/pi-codex-wire/developer-carriers";
import {
	CODEX_DEVELOPER_MESSAGE_TYPE,
	customDeveloperMessageMetadata,
	isCodexDeveloperMessageDetails,
} from "@howaboua/pi-codex-wire/developer-delivery";
import {
	CODEX_REASONING_UPDATE_TYPE,
	codexReasoningLane,
	normalizeCodexConfigurationUpdates,
	readCodexReasoningUpdate,
	supportsCodexReasoningUpdates,
	type CodexReasoningUpdate,
} from "./reasoning-updates.ts";
import {
	CODEX_CURRENT_TIME_REMINDER_TYPE,
	CODEX_TOOLKIT_UPDATE_TYPE,
	isBindingStatusType,
	CODEX_CONTEXT_BRIEFING_TYPE,
} from "./persisted-developer-entries.ts";
import {
	REMOTE_DELIVERY_MESSAGE,
	REMOTE_DELIVERY_RECEIVER,
	readRemoteDelivery,
	remoteDeliveryItems,
	remoteDeliverySource,
	validateRemoteDelivery,
	type RemoteDelivery,
} from "../tools/code-mode/protected-delivery.ts";
import {
	assertRemoteDeliveryPairs,
	isEncryptedFunctionOutput,
	isOriginalExecCall,
} from "../tools/code-mode/protected-delivery-protocol.ts";
import { normalizeResponsesId } from "../providers/openai-responses/shared.ts";
import { prepareResponsesLiteConversationInput } from "../providers/openai-codex/responses-lite.ts";

/** Authenticated carrier through Pi's custom-message-to-user conversion. */
export class CodexDeveloperMessageBridge {
	private readonly carriers = new ResponsesInputCarriers<
		string | CodexReasoningUpdate | RemoteDelivery
	>();

	prepare(
		messages: readonly AgentMessage[],
		active: boolean,
		model?: Model<Api>,
	): AgentMessage[] {
		const execCalls = new Set(
			messages.flatMap((message) =>
				message.role === "assistant"
					? message.content.flatMap((part) =>
							part.type === "toolCall" && part.name === "exec" ? [part.id] : [],
						)
					: [],
			),
		);
		const resultIds = new Set(
			messages.flatMap((message) =>
				message.role === "toolResult" ? [message.toolCallId] : [],
			),
		);
		const seen = new Set<string>();
		const projected: AgentMessage[] = [];
		for (const message of messages) {
			const customMetadata =
				message.role === "custom"
					? customDeveloperMessageMetadata(message.details)
					: undefined;
			if (
				message.role !== "custom" ||
				(message.customType !== CODEX_DEVELOPER_MESSAGE_TYPE &&
					message.customType !== CODEX_CURRENT_TIME_REMINDER_TYPE &&
					message.customType !== CODEX_TOOLKIT_UPDATE_TYPE &&
					!isBindingStatusType(message.customType) &&
					message.customType !== CODEX_CONTEXT_BRIEFING_TYPE &&
					message.customType !== REMOTE_DELIVERY_MESSAGE &&
					message.customType !== CODEX_REASONING_UPDATE_TYPE &&
					customMetadata === undefined)
			) {
				projected.push(message);
				continue;
			}
			if (!active) {
				if (
					message.customType !== REMOTE_DELIVERY_MESSAGE &&
					(message.customType !== CODEX_REASONING_UPDATE_TYPE ||
						customMetadata !== undefined)
				)
					projected.push(message);
				continue;
			}
			const reasoningUpdate =
				customMetadata === undefined &&
				message.customType === CODEX_REASONING_UPDATE_TYPE;
			let value: string | CodexReasoningUpdate | RemoteDelivery;
			let id: string;
			if (message.customType === REMOTE_DELIVERY_MESSAGE) {
				// Only the Codex transport authenticates this account-bound output.
				if (model?.api !== "openai-codex-responses") continue;
				value = readRemoteDelivery(message.details);
				// Pi's selected compaction/window slice owns the cut. Never reconstruct a removed call.
				if (value.protocol === 2 && !execCalls.has(value.originalExecCallId))
					continue;
				if (
					value.protocol === 2 &&
					(!resultIds.has(value.originalExecCallId) ||
						!resultIds.has(value.sourceCallId))
				)
					throw new Error(
						"Remote output is missing its original receipt in the selected history",
					);
				id = value.id;
			} else if (reasoningUpdate) {
				if (!model || !supportsCodexReasoningUpdates(model)) continue;
				value = readCodexReasoningUpdate(message.details);
				if (value.lane !== codexReasoningLane(model)) continue;
				id = value.id;
			} else {
				const metadata = customMetadata ?? message.details;
				if (
					typeof message.content !== "string" ||
					message.content.trim() === "" ||
					!isCodexDeveloperMessageDetails(metadata)
				)
					throw new Error("Malformed persisted Codex developer message");
				value = message.content;
				id = metadata.id;
			}
			projected.push({
				...message,
				content: this.carriers.stage(id, value, seen),
			});
		}
		return projected;
	}

	rewritePayload(
		payload: unknown,
		model?: Model<Api>,
		blockImages = false,
	): unknown {
		let initialEffort: string | undefined;
		const rewritten = this.carriers.rewritePayload(payload, (item, carrier) => {
			if (typeof carrier !== "string" && "origin" in carrier)
				return remoteDeliveryItems(
					{
						...carrier,
						images:
							model?.input.includes("image") === false ? [] : carrier.images,
					},
					blockImages,
				);
			if (typeof carrier !== "string") {
				initialEffort ??= carrier.initialEffort;
				return [
					{
						type: "configuration_update",
						reasoning: { effort: carrier.effort },
					},
				];
			}
			return [toResponsesDeveloperItem(item, carrier)];
		});
		if (
			!initialEffort ||
			!isRecord(rewritten) ||
			!Array.isArray(rewritten["input"])
		)
			return rewritten;
		return normalizeCodexConfigurationUpdates({
			...rewritten,
			input: rewritten["input"],
			reasoning: {
				...(isRecord(rewritten["reasoning"]) ? rewritten["reasoning"] : {}),
				effort: initialEffort,
			},
		});
	}

	clear(): void {
		this.carriers.clear();
	}

	async validateRemotePayload(
		payload: unknown,
		account: () => string | undefined,
		ctx?: ExtensionContext,
		responsesLite = false,
		baseUrl?: string,
		imageCacheSessionId?: string,
	): Promise<void> {
		if (!isRecord(payload) || !Array.isArray(payload["input"])) return;
		assertRemoteDeliveryPairs(payload["input"]);
		await this.validateOriginalExecOutputs(
			payload["input"],
			account,
			ctx,
			responsesLite,
			baseUrl,
			imageCacheSessionId,
		);
		const deliveries = new Map<string, RemoteDelivery>();
		for (const value of this.carriers.values())
			if (typeof value !== "string" && "origin" in value)
				deliveries.set("host_delivery_" + value.id.replaceAll("-", ""), value);
		// Native replay and compaction may already contain the pair rather than a prepared carrier.
		for (let index = 0; index < payload["input"].length; index++) {
			const item: unknown = payload["input"][index];
			if (
				!isRecord(item) ||
				!(
					item["name"] === REMOTE_DELIVERY_RECEIVER ||
					(typeof item["call_id"] === "string" &&
						item["call_id"].startsWith("host_delivery_"))
				)
			)
				continue;
			const callId = item["call_id"];
			if (typeof callId !== "string")
				throw new Error("Invalid Remote delivery pair");
			let delivery = deliveries.get(callId);
			if (!delivery && ctx) {
				const entry = ctx.sessionManager
					.getEntries()
					.find(
						(entry) =>
							entry.type === "custom_message" &&
							entry.customType === REMOTE_DELIVERY_MESSAGE &&
							isRecord(entry.details) &&
							typeof entry.details["id"] === "string" &&
							"host_delivery_" + entry.details["id"].replaceAll("-", "") ===
								callId,
					);
				if (entry?.type === "custom_message")
					delivery = readRemoteDelivery(entry.details);
			}
			if (!delivery)
				throw new Error("Remote delivery is missing its persisted provenance");
			if (!ctx)
				throw new Error("Remote delivery is missing its session context");
			const sourceName = remoteDeliverySource(delivery, ctx);
			const sourceId = normalizeResponsesId(
				delivery.sourceCallId.split("|")[0] ?? "",
			);
			const sourceItems = payload["input"].flatMap((candidate, sourceIndex) =>
				isRecord(candidate) && candidate["call_id"] === sourceId
					? [{ item: candidate, index: sourceIndex }]
					: [],
			);
			const [sourceCall, sourceResult] = sourceItems;
			// Compacted slices may discard both source items. Their canonical ancestry still proves the actual operation.
			if (
				sourceItems.length &&
				(sourceItems.length !== 2 ||
					!sourceCall ||
					!sourceResult ||
					sourceCall.item["name"] !== sourceName ||
					!(
						sourceCall.item["type"] === "custom_tool_call" ||
						sourceCall.item["type"] === "function_call"
					) ||
					!(
						sourceResult.item["type"] === "custom_tool_call_output" ||
						sourceResult.item["type"] === "function_call_output"
					) ||
					sourceCall.index >= sourceResult.index ||
					sourceResult.index >= index)
			)
				throw new Error(
					"Remote delivery precedes or mismatches its original call and result",
				);
			let expected = remoteDeliveryItems(delivery);
			if (responsesLite && delivery.images.length)
				expected = await prepareResponsesLiteConversationInput(
					expected,
					imageCacheSessionId,
				);
			const output: unknown = payload["input"][index + 1];
			if (
				JSON.stringify(item) !== JSON.stringify(expected[0]) ||
				!isRecord(output) ||
				output["type"] !== "function_call_output" ||
				output["call_id"] !== callId ||
				!sameRemoteOutput(
					output["output"],
					(expected[1] as { output: unknown }).output,
					(
						remoteDeliveryItems({ ...delivery, images: [] })[1] as {
							output: unknown;
						}
					).output,
					(remoteDeliveryItems(delivery, true)[1] as { output: unknown })
						.output,
				)
			)
				throw new Error("Remote delivery pair changed content or order");
			validateRemoteDelivery(delivery, account, ctx, baseUrl);
			index++;
		}
	}

	private async validateOriginalExecOutputs(
		input: unknown[],
		account: () => string | undefined,
		ctx: ExtensionContext | undefined,
		responsesLite: boolean,
		baseUrl: string | undefined,
		imageCacheSessionId: string | undefined,
	): Promise<void> {
		const originalIds = new Set(
			input.flatMap((call) =>
				isOriginalExecCall(call) ? [call["call_id"]] : [],
			),
		);
		if (!originalIds.size) return;
		const candidates = new Map<string, RemoteDelivery>();
		const required = new Set<string>();
		for (const value of this.carriers.values())
			if (
				typeof value !== "string" &&
				"origin" in value &&
				value.protocol === 2
			)
				candidates.set(value.id, value);
		for (const entry of ctx?.sessionManager.getBranch() ?? []) {
			if (
				entry.type !== "custom_message" ||
				entry.customType !== REMOTE_DELIVERY_MESSAGE ||
				!isRecord(entry.details) ||
				entry.details["protocol"] !== 2 ||
				typeof entry.details["originalExecCallId"] !== "string"
			)
				continue;
			const originalId = normalizeResponsesId(
				entry.details["originalExecCallId"].split("|")[0] ?? "",
			);
			if (!originalIds.has(originalId)) continue;
			const value = readRemoteDelivery(entry.details);
			candidates.set(value.id, value);
			if (value.outputs.length) required.add(value.id);
		}
		const consumed = new Set<string>();
		for (const [index, item] of input.entries()) {
			if (!isEncryptedFunctionOutput(item)) continue;
			const call = input.find(
				(candidate) =>
					isOriginalExecCall(candidate) &&
					candidate["call_id"] === item["call_id"],
			);
			if (!call) continue; // Direct native encrypted function outputs retain their own route.
			if (!ctx)
				throw new Error("Remote delivery is missing its session context");
			let matched: RemoteDelivery | undefined;
			for (const delivery of candidates.values()) {
				if (
					delivery.protocol !== 2 ||
					consumed.has(delivery.id) ||
					normalizeResponsesId(
						delivery.originalExecCallId.split("|")[0] ?? "",
					) !== item["call_id"]
				)
					continue;
				let expected = remoteDeliveryItems(delivery);
				if (responsesLite && delivery.images.length)
					expected = await prepareResponsesLiteConversationInput(
						expected,
						imageCacheSessionId,
					);
				if (
					sameRemoteOutput(
						item["output"],
						(expected[0] as { output?: unknown } | undefined)?.output,
						(
							remoteDeliveryItems({ ...delivery, images: [] })[0] as
								| { output?: unknown }
								| undefined
						)?.output,
						(
							remoteDeliveryItems(delivery, true)[0] as
								| { output?: unknown }
								| undefined
						)?.output,
					)
				) {
					matched = delivery;
					break;
				}
			}
			if (!matched)
				throw new Error(
					"Remote output changed content or is missing its persisted provenance",
				);
			const sourceName = remoteDeliverySource(matched, ctx);
			const originalId = item["call_id"];
			const sourceId = normalizeResponsesId(
				matched.sourceCallId.split("|")[0] ?? "",
			);
			const original = input.flatMap((candidate, at) =>
				isRecord(candidate) &&
				candidate["call_id"] === originalId &&
				(candidate["type"] === "custom_tool_call" ||
					candidate["type"] === "custom_tool_call_output")
					? [{ item: candidate, at }]
					: [],
			);
			const [exec, receipt] = original;
			if (
				original.length !== 2 ||
				!exec ||
				!receipt ||
				!isOriginalExecCall(exec.item) ||
				receipt.item["type"] !== "custom_tool_call_output" ||
				exec.at >= receipt.at ||
				receipt.at >= index
			)
				throw new Error(
					"Remote output precedes or mismatches its original exec receipt",
				);
			if (sourceName === "wait") {
				const witness = input.flatMap((candidate, at) =>
					isRecord(candidate) && candidate["call_id"] === sourceId
						? [{ item: candidate, at }]
						: [],
				);
				const [wait, result] = witness;
				if (
					witness.length !== 2 ||
					!wait ||
					!result ||
					wait.item["name"] !== "wait" ||
					wait.item["type"] !== "function_call" ||
					result.item["type"] !== "function_call_output" ||
					receipt.at >= wait.at ||
					wait.at >= result.at ||
					result.at >= index
				)
					throw new Error(
						"Remote output precedes or mismatches its genuine wait receipt",
					);
			}
			validateRemoteDelivery(matched, account, ctx, baseUrl);
			consumed.add(matched.id);
		}
		if ([...required].some((id) => !consumed.has(id)))
			throw new Error(
				"Remote exec output group was partially removed; trim the original call and all its outputs together",
			);
	}
}

function sameRemoteOutput(
	actual: unknown,
	expected: unknown,
	withoutImages: unknown,
	blockedImages: unknown,
): boolean {
	// Exact protected text/cipher ordering, allowing only the owning image transform or text-only projection.
	const serializedActual = JSON.stringify(actual);
	return (
		serializedActual === JSON.stringify(expected) ||
		serializedActual === JSON.stringify(withoutImages) ||
		serializedActual === JSON.stringify(blockedImages)
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
