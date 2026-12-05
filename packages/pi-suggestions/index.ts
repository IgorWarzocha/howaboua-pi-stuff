import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { readConfig, type SuggestionConfig } from "./src/config.js";
import {
	conversationSnapshot,
	isHumanTui,
	suggestionContextLeaf,
} from "./src/context.js";
import {
	attachSuggestionEditor,
	type SuggestionEditorHandle,
} from "./src/editor.js";
import { Predictions } from "./src/prediction.js";
import { showSettings } from "./src/settings.js";

export default function suggestions(pi: ExtensionAPI): void {
	let config: SuggestionConfig = { enabled: false };
	let editor: SuggestionEditorHandle | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let request: AbortController | undefined;
	let generation = 0;
	let sessionLifetime = 0;
	let prompts = 0;
	let reportedFailure = false;
	let fallbackModel: string | undefined;
	const predictions = new Predictions();

	function cancel(): void {
		generation++;
		clearTimeout(timer);
		timer = undefined;
		request?.abort();
		request = undefined;
		editor?.clear();
	}

	function reset(): void {
		cancel();
		predictions.reset();
		fallbackModel = undefined;
	}

	function load(ctx: ExtensionContext): void {
		reset();
		try {
			config = readConfig();
			reportedFailure = false;
		} catch (error) {
			config = { enabled: false };
			ctx.ui.notify(
				error instanceof Error ? error.message : String(error),
				"error",
			);
		}
	}

	pi.registerCommand("suggestions", {
		description: "Configure next-prompt suggestions",
		handler: async (_args, ctx) => {
			if (!isHumanTui(pi, ctx)) {
				ctx.ui.notify(
					"Suggestions are available only in a human-controlled terminal session.",
					"info",
				);
				return;
			}
			cancel();
			await showSettings(ctx, (next) => {
				reset();
				config = next;
				reportedFailure = false;
			});
		},
	});

	pi.on("session_start", (_event, ctx) => {
		if (!isHumanTui(pi, ctx)) {
			reset();
			editor?.dispose();
			editor = undefined;
			return;
		}
		load(ctx);
		// Install once. Other extensions may compose this factory on later starts.
		editor ??= attachSuggestionEditor(ctx, cancel);
	});
	pi.on("before_agent_start", () => {
		cancel();
	});
	pi.on("input", () => {
		cancel();
	});
	pi.on("session_before_switch", () => {
		reset();
	});
	pi.on("session_before_fork", () => {
		reset();
	});
	pi.on("session_before_tree", () => {
		reset();
	});
	pi.on("session_before_compact", () => {
		cancel();
	});
	pi.on("session_compact", () => {
		reset();
	});
	pi.on("session_tree", () => {
		reset();
	});
	pi.on("model_select", () => {
		reset();
	});
	pi.on("ui_prompt_start", () => {
		prompts++;
		cancel();
	});
	pi.on("ui_prompt_end", () => {
		prompts = Math.max(0, prompts - 1);
	});
	pi.on("session_shutdown", () => {
		sessionLifetime++;
		reset();
		editor?.dispose();
		editor = undefined;
	});

	pi.on("agent_settled", (event, ctx) => {
		cancel();
		if (!isHumanTui(pi, ctx)) {
			reset();
			return;
		}
		if (event.aborted || !config.enabled || !config.model || !editor) return;
		const selection = config.model;
		const epoch = generation;
		const manager = ctx.sessionManager;
		const sessionId = manager.getSessionId();
		const lifetime = sessionLifetime;
		const leaf = suggestionContextLeaf(manager);
		// Context edits, including Notes window boundaries, append entries. Tree,
		// session and compaction transitions also invalidate the generation.
		const eligible = () =>
			generation === epoch &&
			isHumanTui(pi, ctx) &&
			config.enabled &&
			prompts === 0 &&
			ctx.isIdle() &&
			!ctx.hasPendingMessages() &&
			ctx.ui.getEditorText() === "" &&
			ctx.sessionManager === manager &&
			manager.getSessionId() === sessionId &&
			suggestionContextLeaf(manager) === leaf;
		timer = setTimeout(() => {
			timer = undefined;
			void generate();
		}, 500);
		timer.unref();

		async function generate(): Promise<void> {
			if (!eligible()) return;
			const controller = new AbortController();
			request = controller;
			const signal = AbortSignal.any([
				controller.signal,
				AbortSignal.timeout(15000),
			]);
			try {
				const context = conversationSnapshot(pi, ctx);
				if (!context.ready) return;
				const result = await predictions.predict(
					ctx,
					selection,
					context,
					signal,
					({ api, provider, model, responseModel, usage }) => {
						// A cancelled or discarded draft can still have used tokens.
						if (
							sessionLifetime !== lifetime ||
							ctx.sessionManager !== manager ||
							manager.getSessionId() !== sessionId ||
							!(
								usage.totalTokens ||
								usage.input ||
								usage.output ||
								usage.cacheRead ||
								usage.cacheWrite ||
								usage.cost.total
							)
						)
							return;
						try {
							pi.appendUsage({
								kind: "suggestions",
								provider,
								model: responseModel ?? model,
								usage,
								note: `api: ${api}`,
							});
						} catch (error) {
							ctx.ui.notify(
								`Could not record Suggestions usage: ${String(error)}`,
								"warning",
							);
						}
					},
					config.useChatModelAsFallback,
					(model) => {
						const name = model ? `${model.provider}/${model.id}` : undefined;
						if (name && name !== fallbackModel && eligible() && !signal.aborted)
							ctx.ui.notify(
								`Suggestions are using the current chat model (${name}) as fallback. This may cost more and take longer; its private suggestion history also uses tokens. Change this in /suggestions.`,
								"warning",
							);
						fallbackModel = name;
					},
				);
				if (!eligible() || controller.signal.aborted) return;
				if (signal.aborted) throw new Error("Suggestion request timed out.");
				reportedFailure = false;
				if (result) {
					result.commit();
					editor?.show(result.text);
				}
			} catch (error) {
				if (!eligible() || controller.signal.aborted || reportedFailure) return;
				reportedFailure = true;
				ctx.ui.notify(
					`Suggestions are unavailable. ${error instanceof Error ? error.message : "The request failed."} Chat still works; check Instructions, the model and provider access in /suggestions, or switch suggestions off.`,
					"warning",
				);
			} finally {
				if (request === controller) request = undefined;
			}
		}
	});
}
