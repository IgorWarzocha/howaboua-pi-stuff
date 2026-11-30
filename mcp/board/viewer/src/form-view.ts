import {
	BoxRenderable,
	type CliRenderer,
	SelectRenderable,
	TextareaRenderable,
	TextAttributes,
	TextRenderable,
} from "@opentui/core";
import { singleLine } from "./content.ts";
import type { Palette } from "./palette.ts";
import { text } from "./panes.ts";

export class FormView {
	readonly box: BoxRenderable;
	readonly body: BoxRenderable;
	private readonly heading: TextRenderable;
	private readonly renderer: CliRenderer;
	private palette: Palette;

	constructor(renderer: CliRenderer, palette: Palette) {
		this.renderer = renderer;
		this.palette = palette;
		const { ctx } = renderer.root;
		this.box = new BoxRenderable(ctx, {
			flexDirection: "column",
			flexGrow: 1,
			minHeight: 0,
			paddingX: 1,
		});
		this.heading = text(renderer, "", {
			attributes: TextAttributes.BOLD,
		});
		this.body = new BoxRenderable(ctx, {
			flexDirection: "column",
			flexGrow: 1,
			minHeight: 0,
		});
		this.box.add(this.heading);
		this.box.add(this.body);
	}

	setPalette(palette = this.palette): void {
		this.palette = palette;
		this.heading.fg = palette.accents.discussion;
		for (const child of this.body.getChildren()) {
			if (child instanceof TextareaRenderable) {
				child.textColor = palette.body;
				child.focusedTextColor = palette.body;
				child.backgroundColor = palette.selection;
				child.focusedBackgroundColor = palette.selection;
				child.placeholderColor = palette.muted;
				child.cursorColor = palette.accents.discussion;
				child.selectionBg = palette.searchSelection.background;
				child.selectionFg = palette.searchSelection.foreground;
			} else if (child instanceof SelectRenderable) {
				child.textColor = palette.body;
				child.focusedTextColor = palette.body;
				child.backgroundColor = palette.surface;
				child.focusedBackgroundColor = palette.surface;
				child.selectedBackgroundColor = palette.selection;
				child.selectedTextColor = palette.accents.discussion;
			} else if (child instanceof TextRenderable) child.fg = palette.muted;
		}
	}

	reset(heading: string): void {
		for (const child of this.body.getChildren()) child.destroyRecursively();
		this.heading.content = singleLine(heading);
	}

	label(label: string, wrap = true): void {
		this.body.add(
			text(this.renderer, label, {
				wrapMode: wrap ? "word" : "none",
				truncate: !wrap,
			}),
		);
	}

	select(labels: string[]): SelectRenderable {
		const list = new SelectRenderable(this.renderer.root.ctx, {
			options: labels.map((name) => ({
				name: singleLine(name),
				description: "",
			})),
			showDescription: false,
			showScrollIndicator: true,
			flexGrow: 1,
			minHeight: 1,
		});
		this.body.add(list);
		return list;
	}
}
