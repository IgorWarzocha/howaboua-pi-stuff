import {
	getMarkdownTheme,
	type KeybindingHints,
	type ExtensionAPI,
	type Theme,
} from "@earendil-works/pi-coding-agent";
import {
	Box,
	Markdown,
	MouseRegion,
	TruncatedText,
} from "@earendil-works/pi-tui";
import {
	CODEX_TOOLKIT_UPDATE_TYPE,
	readToolkitUpdate,
} from "../adapter/code-mode/toolkit-updates.ts";
import {
	BINDING_STATUS_TYPES,
	readBindingStatus,
} from "../adapter/binding-status.ts";
import { CODEX_DEVELOPER_MESSAGE_TYPE } from "../developer-messages.ts";
import { hasProviderDeveloperMessageHost } from "@howaboua/pi-codex-wire/developer-delivery";
import {
	BACKGROUND_BASH_WIDGET_ID,
	registerBackgroundBashWidgetShortcuts,
	renderBackgroundBashWidget,
} from "../ui/background-bash-widget.ts";
import type { CodexExtensionRuntime } from "./runtime.ts";

export interface CodexUiController {
	invalidateBackgroundWidget(): void;
	renderBackgroundWidget(): void;
}

export function registerCodexUi(
	pi: ExtensionAPI,
	runtime: CodexExtensionRuntime,
): CodexUiController {
	// Labels must match registered bindings, not later folder config changes.
	const backgroundShellShortcuts = { ...runtime.state.config.ui };
	let renderTimer: ReturnType<typeof setTimeout> | undefined;
	let backgroundWidgetGeneration = 0;
	const cancelScheduledBackgroundRender = () => {
		backgroundWidgetGeneration += 1;
		if (renderTimer) clearTimeout(renderTimer);
		renderTimer = undefined;
	};
	const clearBackgroundWidget = () => {
		cancelScheduledBackgroundRender();
		runtime.backgroundWidget.ctx?.ui.setWidget(
			BACKGROUND_BASH_WIDGET_ID,
			undefined,
		);
	};
	const invalidateBackgroundWidget = () => {
		cancelScheduledBackgroundRender();
		const ctx = runtime.backgroundWidget.ctx;
		runtime.backgroundWidget.ctx = undefined;
		ctx?.ui.setWidget(BACKGROUND_BASH_WIDGET_ID, undefined);
	};
	const renderBackgroundWidget = (generation = backgroundWidgetGeneration) => {
		if (generation !== backgroundWidgetGeneration) return;
		const ctx = runtime.backgroundWidget.ctx;
		if (!ctx) return;
		if (!runtime.state.config.ui.backgroundShellWidget) {
			clearBackgroundWidget();
			return;
		}
		renderBackgroundBashWidget(
			ctx,
			runtime.backgroundWidget,
			runtime.sessions,
			backgroundShellShortcuts,
		);
	};

	registerBackgroundBashWidgetShortcuts(
		pi,
		runtime.backgroundWidget,
		runtime.sessions,
		backgroundShellShortcuts,
		() => runtime.state.config.ui.backgroundShellWidget,
	);
	const renderNotice = createNoticeRenderer();
	pi.registerMessageRenderer(
		"codex-shell-completion",
		(message, { expanded, outputPad, keyHint }, theme) =>
			typeof message.content === "string"
				? renderNotice(
						message,
						"Background shell completion",
						message.content,
						expanded,
						theme,
						keyHint,
						outputPad,
					)
				: undefined,
	);
	// A provider loaded before the toolkit already supplied this renderer.
	if (!hasProviderDeveloperMessageHost(pi))
		pi.registerMessageRenderer<{ title?: unknown }>(
			CODEX_DEVELOPER_MESSAGE_TYPE,
			(message, { expanded, outputPad, keyHint }, theme) =>
				typeof message.content === "string"
					? renderNotice(
							message,
							typeof message.details?.title === "string"
								? message.details.title
								: "Context update",
							message.content,
							expanded,
							theme,
							keyHint,
							outputPad,
						)
					: undefined,
		);
	// Toolkit entries already feed model context through projection. Render that
	// same stored content without sending another message or queuing a turn.
	pi.registerEntryRenderer(
		CODEX_TOOLKIT_UPDATE_TYPE,
		(entry, { expanded, keyHint }, theme) => {
			const update = readToolkitUpdate(entry.data);
			const title = `${update.id === update.rootId ? "Tools" : "Tools updated"} · ${update.tools.length}`;
			return renderNotice(
				entry,
				title,
				update.content,
				expanded,
				theme,
				keyHint,
			);
		},
	);
	for (const customType of Object.values(BINDING_STATUS_TYPES))
		pi.registerEntryRenderer(
			customType,
			(entry, { expanded, keyHint }, theme) => {
				const status = readBindingStatus(entry.data);
				return renderNotice(
					entry,
					status.title,
					status.content,
					expanded,
					theme,
					keyHint,
				);
			},
		);
	runtime.sessions.onSessionChange((reason) => {
		if (
			!runtime.backgroundWidget.ctx ||
			!runtime.state.config.ui.backgroundShellWidget
		)
			return;
		if (reason === "output") {
			if (renderTimer) return;
			const generation = backgroundWidgetGeneration;
			renderTimer = setTimeout(() => {
				renderTimer = undefined;
				renderBackgroundWidget(generation);
			}, 250);
			return;
		}
		cancelScheduledBackgroundRender();
		renderBackgroundWidget();
	});
	return {
		invalidateBackgroundWidget,
		renderBackgroundWidget,
	};
}

function createNoticeRenderer() {
	// Pi recreates renderer output on invalidation. Preserve clicks until the next global toggle.
	const expansion = new WeakMap<
		object,
		{ globalExpanded: boolean; expanded: boolean }
	>();
	return (
		key: object,
		title: string,
		content: string,
		expanded: boolean,
		theme: Theme,
		keyHint: KeybindingHints["keyHint"],
		outputPad = 1,
	) => {
		const previous = expansion.get(key);
		const state =
			previous && previous.globalExpanded === expanded
				? previous
				: { globalExpanded: expanded, expanded };
		expansion.set(key, state);
		const box = new Box(outputPad, 1, (text) =>
			theme.bg("customMessageBg", text),
		);
		const update = () => {
			box.clear();
			box.addChild(
				state.expanded
					? new Markdown(content, 0, 0, getMarkdownTheme(), {
							color: (text) => theme.fg("customMessageText", text),
						})
					: new TruncatedText(
							theme.fg(
								"customMessageLabel",
								title.replace(/\s+/g, " ").trim(),
							) +
								theme.fg(
									"dim",
									` (${keyHint("app.tools.expand", "to expand")})`,
								),
							0,
							0,
						),
			);
		};
		update();
		return new MouseRegion(box, (event) => {
			if (event.type !== "click" || event.button !== "left") return undefined;
			state.expanded = !state.expanded;
			update();
			return { handled: true };
		});
	};
}
