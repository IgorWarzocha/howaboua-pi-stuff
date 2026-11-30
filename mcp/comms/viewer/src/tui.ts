import {
	BoxRenderable,
	CliRenderEvents,
	type CliRenderer,
	InputRenderable,
	InputRenderableEvents,
	type KeyEvent,
	TextAttributes,
	type TextRenderable,
} from "@opentui/core";
import type { BoardBrowser, BrowserView } from "./browser.ts";
import { ComposeForm, type ComposeResult } from "./compose-form.ts";
import { singleLine } from "./content.ts";
import { type Palette, type PaneName, viewerPalette } from "./palette.ts";
import { text } from "./panes.ts";
import type { KeybindingMode } from "./servers.ts";
import { SettingsForm } from "./settings-form.ts";
import type { ThreadActionResult } from "./thread-client.ts";
import { ThreadForm, type ThreadOperation } from "./thread-form.ts";
import { paneOrder, Workspace } from "./workspace.ts";

export function mountViewer(
	renderer: CliRenderer,
	browser: BoardBrowser,
	author?: string,
	keybindings: KeybindingMode = "standard",
): void {
	new Viewer(renderer, browser, author, keybindings);
}

class Viewer {
	private readonly renderer: CliRenderer;
	private readonly browser: BoardBrowser;
	private readonly layout: BoxRenderable;
	private readonly title: TextRenderable;
	private readonly workspace: Workspace;
	private readonly searchBar: BoxRenderable;
	private readonly searchPrompt: TextRenderable;
	private readonly status: TextRenderable;
	private readonly footer: TextRenderable;
	private palette: Palette;
	private focus: PaneName;
	private keybindings: KeybindingMode;
	private input: InputRenderable | undefined;
	private form: ThreadForm | SettingsForm | ComposeForm | undefined;
	private readonly threadAuthor: string | undefined;
	private pendingRead: AbortController | undefined;

	constructor(
		renderer: CliRenderer,
		browser: BoardBrowser,
		author: string | undefined,
		keybindings: KeybindingMode,
	) {
		this.renderer = renderer;
		this.browser = browser;
		this.threadAuthor = author;
		this.keybindings = keybindings;
		this.palette = viewerPalette(renderer.themeMode);
		this.focus = browser.view.threads ? "threads" : "navigation";
		const ctx = renderer.root.ctx;
		this.layout = new BoxRenderable(ctx, {
			width: "100%",
			height: "100%",
			flexDirection: "column",
		});
		this.title = text(renderer, "", {
			attributes: TextAttributes.BOLD,
			paddingX: 1,
			marginBottom: 1,
		});
		this.workspace = new Workspace(
			renderer,
			browser.profiles,
			this.palette,
			(pane) => this.focusPane(pane),
			(pane, index) => {
				if (this.input || this.form) return;
				void this.performAsync(async (signal) => {
					if (pane === "navigation")
						await this.chooseNavigation(index, false, signal);
					else {
						await this.browser.selectThread(index, signal);
						this.focus = "threads";
					}
				});
			},
		);
		this.searchBar = new BoxRenderable(ctx, {
			flexShrink: 0,
			flexDirection: "row",
			visible: false,
			paddingX: 1,
		});
		this.searchPrompt = text(renderer, "/ ", { truncate: false });
		this.searchBar.add(this.searchPrompt);
		this.status = text(renderer, "", {
			visible: false,
			wrapMode: "word",
			maxHeight: 2,
			paddingX: 1,
		});
		this.footer = text(renderer, "", {
			wrapMode: "word",
			maxHeight: 2,
			paddingX: 1,
		});
		this.layout.add(this.title);
		this.layout.add(this.workspace.body);
		this.layout.add(this.searchBar);
		this.layout.add(this.status);
		this.layout.add(this.footer);
		renderer.root.add(this.layout);
		this.setPalette(this.palette);
		this.render();
		renderer.keyInput.on("keypress", this.onKey);
		renderer.once(CliRenderEvents.DESTROY, () => {
			this.pendingRead?.abort();
			this.form?.destroy();
		});
		renderer.on(CliRenderEvents.RESIZE, () => this.render());
		renderer.on(CliRenderEvents.THEME_MODE, (mode) => {
			if (!this.palette.monochrome) this.setPalette(viewerPalette(mode));
		});
	}

	private setPalette(palette: Palette): void {
		this.palette = palette;
		this.renderer.setBackgroundColor(palette.surface);
		this.title.fg = palette.body;
		this.status.fg = palette.notice;
		this.footer.fg = palette.muted;
		this.searchPrompt.fg = palette.accents.threads;
		this.searchBar.backgroundColor = palette.selection;
		this.workspace.setPalette(palette);
		this.form?.view.setPalette(palette);
		this.colorSearchInput();
	}

	private colorSearchInput(): void {
		const input = this.input;
		if (!input) return;
		const { body, muted, selection, accents, searchSelection } = this.palette;
		input.textColor = body;
		input.focusedTextColor = body;
		input.backgroundColor = selection;
		input.focusedBackgroundColor = selection;
		input.placeholderColor = muted;
		input.cursorColor = accents.threads;
		input.selectionBg = searchSelection.background;
		input.selectionFg = searchSelection.foreground;
	}

	private render(): void {
		const view = this.browser.view;
		const url = view.archive?.location.url;
		this.title.content = url ? singleLine(url) : "Board Viewer";
		if (!this.form) this.workspace.render(view, this.focus);
		this.footer.content = this.shortcuts(view);
	}

	private shortcuts(view: BrowserView): string {
		if (this.form) return this.form.shortcuts;
		if (this.input) return "↵ Search   Esc Cancel";
		const vim = this.keybindings === "vim";
		const actions = view.threads ? [vim ? "hl Pane" : "←→ Pane"] : [];
		if (this.focus === "discussion")
			actions.push(
				...(vim ? ["jk Scroll", "^D/^U", "g/G"] : ["↑↓ Scroll", "PgUp/PgDn"]),
			);
		else if (this.focus === "threads")
			actions.push(...(vim ? ["jk Select", "g/G"] : ["↑↓ Select"]));
		else
			actions.push(
				...(vim ? ["jk Select", "g/G", "↵ Open"] : ["↑↓ Select", "↵ Open"]),
			);
		if (view.threads) actions.push("/ Search");
		if (view.archive?.board) actions.push("w New");
		if (view.discussion && this.focus !== "navigation")
			actions.push("a Reply", "c Status", "x Delete");
		if (view.archive) actions.push("r Refresh");
		const focused =
			this.focus === "threads"
				? view.threads
				: this.focus === "discussion"
					? view.discussion
					: null;
		if (focused) {
			if (this.focus === "threads" || view.discussion?.page.summary)
				actions.push(focused.request.full ? "f Summary" : "f Originals");
			if (focused.request.cursors.length > 1) actions.push("p Prev");
			if (focused.page.nextCursor) actions.push("n Next");
		}
		actions.push("s Settings");
		return [...actions, "q Quit"].join("   ");
	}

	private focusPane(pane: PaneName): void {
		if (this.input || this.form || this.focus === pane || !this.canFocus(pane))
			return;
		this.focus = pane;
		this.render();
	}

	private canFocus(pane: PaneName): boolean {
		return pane === "navigation" || this.browser.view[pane] !== null;
	}

	private moveFocus(delta: number, wrap = false): void {
		const available = paneOrder.filter((pane) => this.canFocus(pane));
		const next = available.indexOf(this.focus) + delta;
		const pane =
			available[wrap ? (next + available.length) % available.length : next];
		if (pane) this.focus = pane;
	}

	private async chooseNavigation(
		index: number,
		moveToThreads: boolean,
		signal: AbortSignal,
	): Promise<void> {
		const target = this.workspace.navigationTarget(index);
		if (!target) return;
		await this.browser.choose(target, signal);
		this.workspace.navigationCursor = index;
		this.focus =
			moveToThreads && this.browser.view.threads ? "threads" : "navigation";
	}

	private async jump(
		edge: "top" | "bottom",
		signal: AbortSignal,
	): Promise<void> {
		if (this.focus === "discussion") {
			this.workspace.discussion.scroll.scrollTo(edge === "top" ? 0 : Infinity);
			return;
		}
		const list = this.workspace[this.focus];
		if (!list.length) return;
		const next = edge === "top" ? 0 : list.length - 1;
		if (this.focus === "navigation") this.workspace.navigationCursor = next;
		else await this.browser.selectThread(next, signal);
	}

	private async move(
		delta: number,
		viewport: boolean,
		signal: AbortSignal,
	): Promise<void> {
		if (this.focus === "discussion") {
			this.workspace.discussion.scroll.scrollBy(
				delta,
				viewport ? "viewport" : "absolute",
			);
			return;
		}
		const list = this.workspace[this.focus];
		const amount = viewport ? Math.max(1, list.scroll.viewport.height) : 1;
		const index =
			this.focus === "navigation"
				? this.workspace.navigationCursor
				: this.browser.view.selectedThread;
		const next = Math.max(0, Math.min(index + amount * delta, list.length - 1));
		if (this.focus === "navigation") this.workspace.navigationCursor = next;
		else await this.browser.selectThread(next, signal);
	}

	private setStatus(error?: unknown): void {
		this.status.visible = error !== undefined;
		this.status.content =
			error === undefined
				? ""
				: singleLine(error instanceof Error ? error.message : String(error));
	}

	private perform(action: () => void): void {
		try {
			action();
			this.setStatus();
			this.render();
		} catch (error) {
			this.setStatus(error);
		}
	}

	private async performAsync(
		action: (signal: AbortSignal) => Promise<void>,
	): Promise<void> {
		this.pendingRead?.abort();
		const controller = new AbortController();
		this.pendingRead = controller;
		try {
			await action(controller.signal);
			if (controller.signal.aborted) return;
			this.setStatus();
			this.render();
		} catch (error) {
			if (controller.signal.aborted) return;
			this.setStatus(error);
			this.render();
		} finally {
			if (this.pendingRead === controller) this.pendingRead = undefined;
		}
	}

	private openSearch(): void {
		const threads = this.browser.view.threads;
		if (!threads) return;
		this.focus = "threads";
		const input = new InputRenderable(this.renderer.root.ctx, {
			value: threads.request.query,
			maxLength: 1000,
			placeholder: "Search threads",
			flexGrow: 1,
			minWidth: 0,
		});
		this.searchBar.visible = true;
		this.searchBar.add(input);
		this.input = input;
		this.colorSearchInput();
		input.focus();
		input.on(InputRenderableEvents.ENTER, () => {
			const query = input.value.trim();
			this.closeSearch();
			void this.performAsync((signal) => this.browser.search(query, signal));
		});
	}

	private closeSearch(): void {
		this.input?.blur();
		this.input?.destroyRecursively();
		this.input = undefined;
		this.searchBar.visible = false;
	}

	private openThreadForm(operation: ThreadOperation): void {
		if (this.focus === "navigation") return;
		const target = this.browser.threadTarget;
		if (!target) return;
		this.pendingRead?.abort();
		this.openForm(
			new ThreadForm(
				this.renderer,
				target,
				this.palette,
				this.threadAuthor,
				operation,
				{
					changed: this.formChanged,
					cancel: this.cancelForm,
					saved: (result) => void this.threadActionSaved(result),
				},
			),
		);
	}

	private openPostForm(): void {
		const target = this.browser.boardTarget;
		if (!target) return;
		this.pendingRead?.abort();
		this.openForm(
			new ComposeForm(
				this.renderer,
				{
					kind: "post",
					client: target.client,
					boardId: target.boardId,
					defaultChannel: target.defaultChannel,
				},
				this.palette,
				this.threadAuthor,
				{
					changed: this.formChanged,
					cancel: this.cancelForm,
					saved: (result) => void this.composeSaved(result),
				},
			),
		);
	}

	private openReplyForm(): void {
		if (this.focus === "navigation") return;
		const target = this.browser.threadTarget;
		if (!target) return;
		if (target.status !== "open") {
			this.setStatus("Thread is closed. Press c to reopen before replying.");
			this.render();
			return;
		}
		this.pendingRead?.abort();
		this.openForm(
			new ComposeForm(
				this.renderer,
				{ kind: "reply", target },
				this.palette,
				this.threadAuthor,
				{
					changed: this.formChanged,
					cancel: this.cancelForm,
					saved: (result) => void this.composeSaved(result),
				},
			),
		);
	}

	private readonly formChanged = (notice?: unknown): void => {
		this.setStatus(notice);
		this.render();
	};

	private readonly cancelForm = (): void => {
		this.perform(() => this.closeForm());
	};

	private openForm(form: ThreadForm | SettingsForm | ComposeForm): void {
		this.form = form;
		this.workspace.body.visible = false;
		this.layout.insertBefore(form.view.box, this.status);
	}

	private closeForm(): void {
		this.form?.destroy();
		this.form = undefined;
		this.workspace.body.visible = true;
	}

	private async composeSaved(result: ComposeResult): Promise<void> {
		this.closeForm();
		const notice =
			result.kind === "posted"
				? `Posted new thread in #${result.channel}.`
				: "Reply posted.";
		try {
			this.focus = (
				result.kind === "posted"
					? await this.browser.refresh(
							"post",
							undefined,
							result.threadId,
							result.channel,
						)
					: await this.browser.refresh("status")
			)
				? "discussion"
				: "threads";
			this.setStatus(notice);
		} catch (error) {
			this.setStatus(
				`${notice} Could not refresh: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		this.render();
	}

	private async threadActionSaved(result: ThreadActionResult): Promise<void> {
		this.closeForm();
		const notice = {
			open: "Thread reopened.",
			completed: "Thread completed and summary saved.",
			abandoned: "Thread abandoned and summary saved.",
			deleted: "Thread deleted.",
			queued: "Closure queued on Board server.",
			"queue cancelled": "Queued closure cancelled. The thread is open.",
		}[result];
		try {
			if (result === "deleted") {
				await this.browser.refresh("delete");
				this.focus = "threads";
			} else {
				const queueChanged =
					result === "queued" || result === "queue cancelled";
				this.focus = (await this.browser.refresh(
					queueChanged ? "browse" : "status",
				))
					? "discussion"
					: "threads";
			}
			this.setStatus(notice);
		} catch (error) {
			this.setStatus(
				`${notice} Could not refresh: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		this.render();
	}

	private readonly onKey = (key: KeyEvent): void => {
		if (this.form) {
			this.form.handleKey(key);
			return;
		}
		if (
			this.keybindings === "vim" &&
			!this.input &&
			key.ctrl &&
			!key.meta &&
			!key.option &&
			!key.super &&
			(key.name === "d" || key.name === "u")
		) {
			key.preventDefault();
			const delta = key.name === "d" ? 1 : -1;
			void this.performAsync((signal) => this.move(delta, true, signal));
			return;
		}
		if (key.ctrl || key.meta || key.option || key.super) return;
		if (this.input) {
			if (key.name === "escape") {
				key.preventDefault();
				this.perform(() => this.closeSearch());
			}
			return;
		}
		if (key.name === "q") {
			this.renderer.destroy();
			return;
		}
		if (key.name === "s") {
			key.preventDefault();
			this.pendingRead?.abort();
			this.perform(() =>
				this.openForm(
					new SettingsForm(
						this.renderer,
						this.browser.activeClient,
						this.palette,
						this.keybindings,
						{
							changed: this.formChanged,
							cancel: this.cancelForm,
							keybindingsChanged: (mode) => {
								this.keybindings = mode;
							},
						},
					),
				),
			);
			return;
		}
		if (key.sequence === "/") {
			key.preventDefault();
			this.perform(() => this.openSearch());
			return;
		}
		if (key.name === "w") {
			key.preventDefault();
			this.perform(() => this.openPostForm());
			return;
		}
		if (key.name === "a") {
			key.preventDefault();
			this.perform(() => this.openReplyForm());
			return;
		}
		if (key.name === "c" || key.name === "x") {
			key.preventDefault();
			this.perform(() =>
				this.openThreadForm(key.name === "c" ? "status" : "delete"),
			);
			return;
		}
		if (this.isNavigationKey(key))
			void this.performAsync((signal) => this.navigate(key, signal));
	};

	private isNavigationKey(key: KeyEvent): boolean {
		const standard = [
			"tab",
			"left",
			"escape",
			"right",
			"up",
			"down",
			"pageup",
			"pagedown",
			"return",
			"n",
			"p",
			"f",
			"r",
		];
		if (standard.includes(key.name)) return true;
		if (this.keybindings !== "vim") return false;
		return (
			["h", "j", "k", "l"].includes(key.name) ||
			key.sequence === "g" ||
			key.sequence === "G"
		);
	}

	private async navigate(key: KeyEvent, signal: AbortSignal): Promise<void> {
		if (this.keybindings === "vim") {
			if (key.sequence === "g") {
				await this.jump("top", signal);
				return;
			}
			if (key.sequence === "G") {
				await this.jump("bottom", signal);
				return;
			}
			if (key.name === "h") {
				this.moveFocus(-1);
				return;
			}
			if (key.name === "l") {
				this.moveFocus(1);
				return;
			}
			if (key.name === "j") {
				await this.move(1, false, signal);
				return;
			}
			if (key.name === "k") {
				await this.move(-1, false, signal);
				return;
			}
		}
		switch (key.name) {
			case "tab":
				this.moveFocus(key.shift ? -1 : 1, true);
				break;
			case "left":
			case "escape":
				this.moveFocus(-1);
				break;
			case "right":
				this.moveFocus(1);
				break;
			case "up":
				await this.move(-1, false, signal);
				break;
			case "down":
				await this.move(1, false, signal);
				break;
			case "pageup":
				await this.move(-1, true, signal);
				break;
			case "pagedown":
				await this.move(1, true, signal);
				break;
			case "return":
				if (this.focus === "navigation")
					await this.chooseNavigation(
						this.workspace.navigationCursor,
						true,
						signal,
					);
				else if (this.focus === "threads") this.moveFocus(1);
				break;
			case "n":
			case "p":
				if (this.focus !== "navigation")
					await this.browser.turnPage(
						this.focus,
						key.name === "n" ? "next" : "previous",
						signal,
					);
				break;
			case "f":
				if (this.focus !== "navigation")
					await this.browser.toggleFull(this.focus, signal);
				break;
			case "r":
				await this.browser.refresh("browse", signal);
				if (!this.canFocus(this.focus)) this.focus = "threads";
		}
	}
}
