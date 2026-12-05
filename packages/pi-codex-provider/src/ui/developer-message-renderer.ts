import {
	getMarkdownTheme,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import {
	Box,
	Markdown,
	MouseRegion,
	TruncatedText,
} from "@earendil-works/pi-tui";
import { CODEX_DEVELOPER_MESSAGE_TYPE } from "@howaboua/pi-codex-wire/developer-delivery";

export function registerDeveloperMessageRenderer(pi: ExtensionAPI): void {
	// Keep manual expansion through rerenders, until Pi's global toggle changes.
	const expansion = new WeakMap<
		object,
		{ globalExpanded: boolean; expanded: boolean }
	>();
	pi.registerMessageRenderer<{ title?: unknown }>(
		CODEX_DEVELOPER_MESSAGE_TYPE,
		(message, { expanded, outputPad, keyHint }, theme) => {
			const content = message.content;
			if (typeof content !== "string") return undefined;
			const title =
				typeof message.details?.title === "string"
					? message.details.title
					: "Context update";
			const previous = expansion.get(message);
			const state =
				previous && previous.globalExpanded === expanded
					? previous
					: { globalExpanded: expanded, expanded };
			expansion.set(message, state);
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
		},
	);
}
