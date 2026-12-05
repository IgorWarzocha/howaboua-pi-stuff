import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Append dictated text into Pi's editor draft with space-boundary joining, without sending. */
export function appendDictationToEditor(
	ctx: ExtensionContext,
	text: string,
): void {
	const trimmed = text.trim();
	if (!trimmed) return;
	const existing = ctx.ui.getEditorText();
	ctx.ui.setEditorText(
		`${existing}${existing && !/\s$/.test(existing) ? " " : ""}${trimmed}`,
	);
}
