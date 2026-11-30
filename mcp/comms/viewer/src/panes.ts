import {
	BoxRenderable,
	type CliRenderer,
	MouseButton,
	ScrollBoxRenderable,
	TextAttributes,
	TextRenderable,
} from "@opentui/core";
import { type PanelRow, singleLine } from "./content.ts";
import type { Palette, PaneName } from "./palette.ts";

export function text(
	renderer: CliRenderer,
	content: string,
	options: ConstructorParameters<typeof TextRenderable>[1] = {},
): TextRenderable {
	return new TextRenderable(renderer.root.ctx, {
		content,
		flexShrink: 0,
		selectable: false,
		wrapMode: "none",
		truncate: true,
		...options,
	});
}

export class Pane {
	readonly box: BoxRenderable;
	readonly scroll: ScrollBoxRenderable;
	private readonly heading: TextRenderable;
	private readonly context: TextRenderable;
	private readonly name: PaneName;
	protected palette: Palette;

	constructor(
		renderer: CliRenderer,
		name: PaneName,
		palette: Palette,
		focus: () => void,
	) {
		this.name = name;
		this.palette = palette;
		this.box = new BoxRenderable(renderer.root.ctx, {
			flexDirection: "column",
			flexShrink: 0,
			paddingX: 1,
			border: [],
			onMouseDown: (event) => {
				if (event.button === MouseButton.LEFT) focus();
			},
		});
		this.heading = text(renderer, "", {
			attributes: TextAttributes.BOLD,
		});
		this.context = text(renderer, "", { height: 1 });
		this.scroll = new ScrollBoxRenderable(renderer.root.ctx, {
			flexGrow: 1,
			minHeight: 0,
			scrollY: true,
			focusable: false,
		});
		this.box.add(this.heading);
		this.box.add(this.context);
		this.box.add(this.scroll);
		this.colorFrame();
	}

	protected get accent(): Palette["body"] {
		return this.palette.accents[this.name];
	}

	protected get mutedAttributes(): number {
		return this.palette.monochrome ? TextAttributes.DIM : 0;
	}

	setPalette(palette: Palette): void {
		this.palette = palette;
		this.colorFrame();
	}

	private colorFrame(): void {
		const { divider, muted, surface } = this.palette;
		this.box.borderColor = divider;
		this.heading.fg = this.accent;
		this.context.fg = muted;
		this.context.attributes = this.mutedAttributes;
		const bar = this.scroll.verticalScrollBar;
		bar.trackOptions = { foregroundColor: divider, backgroundColor: surface };
		bar.arrowOptions = { foregroundColor: divider, backgroundColor: surface };
	}

	title(label: string, focused: boolean, context = ""): void {
		this.heading.content = `${focused ? "▸ " : ""}${singleLine(label)}`;
		this.context.content = singleLine(context);
	}

	clear(): void {
		for (const child of this.scroll.getChildren()) child.destroyRecursively();
		this.scroll.scrollTo(0);
	}
}

interface Row {
	container: BoxRenderable;
	node: TextRenderable;
	suffix: TextRenderable | undefined;
	data: PanelRow;
}

export class ListPane extends Pane {
	private readonly renderer: CliRenderer;
	private readonly choose: (index: number) => void;
	private rows: Row[] = [];
	private sections: TextRenderable[] = [];
	private empty: TextRenderable | undefined;
	private selected = -1;
	private focused = false;

	constructor(
		renderer: CliRenderer,
		name: PaneName,
		palette: Palette,
		focus: () => void,
		choose: (index: number) => void,
	) {
		super(renderer, name, palette, focus);
		this.renderer = renderer;
		this.choose = choose;
	}

	get length(): number {
		return this.rows.length;
	}

	show(rows: PanelRow[], empty: string): void {
		this.clear();
		this.rows = [];
		this.sections = [];
		this.empty = undefined;
		this.selected = -1;
		for (const [index, data] of rows.entries()) this.addRow(data, index);
		if (!rows.length) {
			this.empty = text(this.renderer, empty, {
				fg: this.palette.muted,
				wrapMode: "word",
				truncate: false,
			});
			this.scroll.add(this.empty);
		}
	}

	override setPalette(palette: Palette): void {
		super.setPalette(palette);
		for (const section of this.sections) section.fg = this.accent;
		if (this.empty) this.empty.fg = this.palette.muted;
		for (const index of this.rows.keys())
			this.mark(index, this.selected === index);
	}

	select(index: number, focused: boolean, reveal: boolean): void {
		const emphasisChanged = this.focused !== focused;
		this.focused = focused;
		if (this.selected !== index) {
			this.mark(this.selected, false);
			this.selected = index;
			this.mark(index, true);
		} else if (emphasisChanged) this.mark(index, true);
		const row = this.rows[index];
		if (row && reveal && this.box.visible)
			this.scroll.scrollChildIntoView(row.container);
	}

	private addRow(data: PanelRow, index: number): void {
		if (data.section) {
			const section = text(this.renderer, data.section, {
				fg: this.accent,
				attributes: TextAttributes.BOLD,
				marginTop: index === 0 ? 0 : 1,
			});
			this.sections.push(section);
			this.scroll.add(section);
		}
		const container = new BoxRenderable(this.renderer.root.ctx, {
			flexDirection: "row",
			flexShrink: 0,
			onMouseDown: (event) => {
				if (event.button !== MouseButton.LEFT) return;
				event.stopPropagation();
				this.choose(index);
			},
		});
		const node = text(this.renderer, "");
		container.add(node);
		const suffix = data.suffix
			? text(this.renderer, singleLine(data.suffix), {
					marginLeft: 2,
					flexShrink: 1,
					minWidth: 0,
				})
			: undefined;
		if (suffix) container.add(suffix);
		this.scroll.add(container);
		this.rows.push({ container, node, suffix, data });
		this.mark(index, false);
	}

	private mark(index: number, selected: boolean): void {
		const row = this.rows[index];
		if (!row) return;
		const cursor = selected && this.focused;
		const { body, selection, trail, muted, monochrome } = this.palette;
		const marker = selected ? "›" : row.data.active ? "•" : " ";
		row.node.content = `${marker} ${singleLine(row.data.label)}`;
		row.node.fg = cursor || row.data.active ? this.accent : body;
		row.node.attributes =
			(cursor || row.data.active ? TextAttributes.BOLD : 0) |
			(cursor && monochrome ? TextAttributes.INVERSE : 0);
		row.container.backgroundColor =
			selected && !monochrome ? (cursor ? selection : trail) : "transparent";
		if (row.suffix) {
			row.suffix.fg = muted;
			row.suffix.attributes = this.mutedAttributes;
		}
	}
}
