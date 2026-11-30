import {
	BoxRenderable,
	type CliRenderer,
	type TextRenderable,
} from "@opentui/core";
import type { ServerProfile } from "./servers.ts";
import type {
	BrowserView,
	Discussion,
	NavigationTarget,
	ThreadList,
} from "./browser.ts";
import {
	discussionBlocks,
	discussionTitle,
	displayText,
	navigationEmpty,
	type NavigationRow,
	navigationRows,
	singleLine,
	threadEmpty,
	threadRows,
	threadTitle,
} from "./content.ts";
import type { Palette, PaneName } from "./palette.ts";
import { ListPane, Pane, text } from "./panes.ts";

export const paneOrder: readonly PaneName[] = [
	"navigation",
	"threads",
	"discussion",
];

function columnWidths(
	width: number,
	focus: PaneName,
	list: ThreadList | null,
): Record<PaneName, number> {
	if (!list) return { navigation: width, threads: 0, discussion: 0 };
	const threads = list.request.channel === null ? 28 : 22;
	const minNavigation = 27;
	const minDiscussion = 34;
	if (width >= minNavigation + threads + minDiscussion) {
		const navigation = Math.min(
			42,
			width - threads - minDiscussion,
			Math.max(minNavigation, Math.floor(width * 0.31)),
		);
		return {
			navigation,
			threads,
			discussion: width - navigation - threads,
		};
	}
	if (width >= threads + minDiscussion) {
		if (focus === "navigation")
			return { navigation: width - threads, threads, discussion: 0 };
		return { navigation: 0, threads, discussion: width - threads };
	}
	return { navigation: 0, threads: 0, discussion: 0, [focus]: width };
}

export class Workspace {
	readonly body: BoxRenderable;
	readonly navigation: ListPane;
	readonly threads: ListPane;
	readonly discussion: Pane;
	navigationCursor = -1;
	private readonly renderer: CliRenderer;
	private readonly profiles: readonly ServerProfile[];
	private palette: Palette;
	private discussionNodes: { node: TextRenderable; tone: "muted" | "body" }[] =
		[];
	private navRows: NavigationRow[] = [];
	private rendered: BrowserView | undefined;
	private renderedDiscussion: Discussion | null | undefined;
	private previousFocus: PaneName | undefined;
	private widths: Record<PaneName, number> = {
		navigation: 0,
		threads: 0,
		discussion: 0,
	};

	constructor(
		renderer: CliRenderer,
		profiles: readonly ServerProfile[],
		palette: Palette,
		focus: (name: PaneName) => void,
		choose: (name: "navigation" | "threads", index: number) => void,
	) {
		this.renderer = renderer;
		this.profiles = profiles;
		this.palette = palette;
		this.body = new BoxRenderable(renderer.root.ctx, {
			flexDirection: "row",
			flexGrow: 1,
			minHeight: 0,
		});
		this.navigation = new ListPane(
			renderer,
			"navigation",
			palette,
			() => focus("navigation"),
			(index) => choose("navigation", index),
		);
		this.threads = new ListPane(
			renderer,
			"threads",
			palette,
			() => focus("threads"),
			(index) => choose("threads", index),
		);
		this.discussion = new Pane(renderer, "discussion", palette, () =>
			focus("discussion"),
		);
		for (const name of paneOrder) this.body.add(this[name].box);
	}

	setPalette(palette: Palette): void {
		if (this.palette === palette) return;
		this.palette = palette;
		for (const name of paneOrder) this[name].setPalette(palette);
		for (const { node, tone } of this.discussionNodes) node.fg = palette[tone];
	}

	navigationTarget(index: number): NavigationTarget | undefined {
		return this.navRows[index]?.target;
	}

	render(view: BrowserView, focus: PaneName): void {
		const previous = this.rendered;
		const oldWidths = this.widths;
		const widths = this.layout(view, focus);
		const navChanged =
			!previous ||
			view.archive !== previous.archive ||
			view.threads?.request.channel !== previous.threads?.request.channel;
		const listChanged = !previous || view.threads !== previous.threads;
		if (navChanged) {
			const previousTarget = this.navRows[this.navigationCursor]?.target;
			this.navRows = navigationRows(view, this.profiles);
			this.navigation.show(this.navRows, navigationEmpty(view));
			if (this.navigationCursor < 0) {
				this.navigationCursor = Math.max(
					0,
					this.navRows.findLastIndex((row) => row.active),
				);
			} else if (previousTarget) {
				const matched = this.navRows.findIndex((row) =>
					sameTarget(row.target, previousTarget),
				);
				this.navigationCursor =
					matched >= 0
						? matched
						: Math.max(
								0,
								Math.min(this.navigationCursor, this.navRows.length - 1),
							);
			} else {
				this.navigationCursor = Math.max(
					0,
					Math.min(this.navigationCursor, this.navRows.length - 1),
				);
			}
		}
		if (listChanged)
			this.threads.show(threadRows(view.threads), threadEmpty(view));
		if (widths.discussion > 0 && this.renderedDiscussion !== view.discussion)
			this.showDiscussion(view.discussion);

		this.navigation.select(
			this.navigationCursor,
			focus === "navigation",
			focus === "navigation",
		);
		this.threads.select(
			view.selectedThread,
			focus === "threads",
			listChanged ||
				view.selectedThread !== previous.selectedThread ||
				widths.threads !== oldWidths.threads ||
				(focus === "threads" && this.previousFocus !== focus),
		);
		this.navigation.title("Browse", focus === "navigation");
		const query = view.threads?.request.query;
		this.threads.title(
			threadTitle(view.threads),
			focus === "threads",
			query ? `/ ${query}` : "",
		);
		this.discussion.title(
			discussionTitle(view.discussion),
			focus === "discussion",
		);
		this.rendered = view;
		this.previousFocus = focus;
	}

	private layout(view: BrowserView, focus: PaneName): Record<PaneName, number> {
		const widths = columnWidths(this.renderer.width, focus, view.threads);
		if (paneOrder.every((name) => widths[name] === this.widths[name]))
			return this.widths;
		const last = paneOrder.findLast((name) => widths[name] > 0);
		for (const name of paneOrder) {
			const { box } = this[name];
			box.visible = widths[name] > 0;
			if (box.visible) {
				box.width = widths[name];
				// OpenTUI re-enables all edges when recolouring a false border.
				box.border = name === last ? [] : ["right"];
			}
		}
		this.widths = widths;
		return widths;
	}

	private showDiscussion(view: Discussion | null): void {
		this.discussion.clear();
		this.discussionNodes = [];
		for (const block of discussionBlocks(view)) {
			this.addDiscussionText(singleLine(block.label), "muted");
			this.addDiscussionText(displayText(block.body), "body");
		}
		if (!view) this.addDiscussionText("No thread selected.", "muted");
		this.renderedDiscussion = view;
	}

	private addDiscussionText(content: string, tone: "muted" | "body"): void {
		const node = text(this.renderer, content, {
			fg: this.palette[tone],
			...(tone === "body"
				? { wrapMode: "word", truncate: false, marginBottom: 1 }
				: {}),
		});
		this.discussion.scroll.add(node);
		this.discussionNodes.push({ node, tone });
	}
}

function sameTarget(a: NavigationTarget, b: NavigationTarget): boolean {
	if (a.kind !== b.kind) return false;
	switch (a.kind) {
		case "channel":
			return b.kind === "channel" && a.name === b.name;
		case "board":
			return b.kind === "board" && a.id === b.id;
		case "profile":
			return b.kind === "profile" && a.profile.name === b.profile.name;
	}
}
