import type { BoardSettings } from "@howaboua/agent-comms-core/settings";
import {
	type CliRenderer,
	type KeyEvent,
	SelectRenderableEvents,
} from "@opentui/core";
import { FormView } from "./form-view.ts";
import { showModelPicker } from "./model-picker.ts";
import type { Palette } from "./palette.ts";
import {
	type BoardServerClient,
	type KeybindingMode,
	writeKeybindings,
} from "./servers.ts";
import {
	type BoardSummaryReasoning,
	loadAuthenticatedModels,
	readBoardSettings,
	type SummaryModel,
	writeBoardSettings,
} from "./summary-client.ts";

type Step =
	| { kind: "loading" }
	| { kind: "menu" }
	| { kind: "models"; navigate: (key: KeyEvent) => void }
	| { kind: "reasoning" }
	| { kind: "saving" };

interface SettingRow {
	label: string;
	choose: () => void;
}

interface SettingsEvents {
	changed: (notice?: unknown) => void;
	cancel: () => void;
	keybindingsChanged: (mode: KeybindingMode) => void;
}

const title = "Settings";
const automaticReasoning = "Automatic, high when supported";

export class SettingsForm {
	readonly view: FormView;
	private readonly lifetime = new AbortController();
	private readonly renderer: CliRenderer;
	private readonly client: BoardServerClient | undefined;
	private readonly events: SettingsEvents;
	private keybindings: KeybindingMode;
	private saved: BoardSettings = { summary: null };
	private draft = this.saved;
	private loaded = false;
	private loadAbort: AbortController | undefined;
	private catalog: SummaryModel[] | undefined;
	private step: Step = { kind: "menu" };
	private row = 0;

	constructor(
		renderer: CliRenderer,
		client: BoardServerClient | undefined,
		palette: Palette,
		keybindings: KeybindingMode,
		events: SettingsEvents,
	) {
		this.renderer = renderer;
		this.client = client;
		this.keybindings = keybindings;
		this.events = events;
		this.view = new FormView(renderer, palette);
		if (client) {
			this.step = { kind: "loading" };
			this.showProgress("Loading Board settings…");
			void this.load();
		} else {
			this.showMenu();
		}
	}

	get shortcuts(): string {
		switch (this.step.kind) {
			case "loading":
				return "Esc Back";
			case "menu":
				return `↑↓ Select   ↵ Toggle / Open   Esc ${this.dirty ? "Discard" : "Back"}`;
			case "models":
				return "↑↓ Model   ↵ Select   Esc Back";
			case "reasoning":
				return "↑↓ Reasoning   ↵ Select   Esc Back";
			case "saving":
				return "";
		}
	}

	handleKey(key: KeyEvent): void {
		if (key.ctrl || key.meta || key.option || key.super) return;
		if (key.name === "escape") {
			key.preventDefault();
			if (this.step.kind === "saving") return;
			if (this.step.kind === "loading") {
				this.loadAbort?.abort();
				this.loadAbort = undefined;
				this.showMenu();
				return;
			}
			if (this.step.kind === "models" || this.step.kind === "reasoning")
				this.showMenu();
			else this.events.cancel();
		} else if (this.step.kind === "models") this.step.navigate(key);
	}

	destroy(): void {
		this.loadAbort?.abort();
		this.lifetime.abort();
		this.view.box.destroyRecursively();
	}

	private get dirty(): boolean {
		return (
			this.loaded &&
			(this.draft.summary?.model !== this.saved.summary?.model ||
				this.draft.summary?.reasoning !== this.saved.summary?.reasoning)
		);
	}

	private showProgress(message: string): void {
		this.view.reset(title);
		this.view.label(message);
		this.view.setPalette();
	}

	private async load(): Promise<void> {
		if (!this.client) return;
		const loadAbort = new AbortController();
		this.loadAbort = loadAbort;
		const signal = AbortSignal.any([this.lifetime.signal, loadAbort.signal]);
		try {
			const settings = await readBoardSettings(this.client, signal);
			if (signal.aborted) return;
			this.loadAbort = undefined;
			this.loaded = true;
			this.draft = this.saved = settings;
			this.showMenu();
		} catch (error) {
			if (signal.aborted) return;
			this.loadAbort = undefined;
			this.loaded = false;
			this.showMenu(error);
		}
	}

	private toggleKeybindings(): void {
		const next: KeybindingMode =
			this.keybindings === "vim" ? "standard" : "vim";
		writeKeybindings(next);
		this.keybindings = next;
		this.events.keybindingsChanged(next);
		this.showMenu(
			next === "vim"
				? "Vim keybindings enabled (h/j/k/l, ^D/^U, g/G)."
				: "Standard keybindings enabled.",
		);
	}

	private showMenu(notice?: unknown): void {
		this.view.reset(title);
		this.step = { kind: "menu" };
		const rows: SettingRow[] = [
			{
				label: `Keybindings: ${this.keybindings === "vim" ? "Vim" : "Standard"}`,
				choose: () => this.toggleKeybindings(),
			},
		];
		if (this.client && !this.loaded) {
			rows.push({
				label: "Retry loading Board settings",
				choose: () => {
					this.step = { kind: "loading" };
					this.showProgress("Loading Board settings…");
					this.events.changed();
					void this.load();
				},
			});
		} else if (this.client && this.loaded) {
			const summary = this.draft.summary;
			rows.push({
				label: `Summary model: ${summary?.model ?? "Not set"}`,
				choose: () => void this.openModelOptions("models"),
			});
			if (summary) {
				rows.push(
					{
						label: `Reasoning: ${summary.reasoning ?? automaticReasoning}`,
						choose: () => void this.openModelOptions("reasoning"),
					},
					{
						label: "Clear summary model",
						choose: () => {
							this.draft = { summary: null };
							this.showMenu();
						},
					},
				);
			}
			if (this.dirty)
				rows.push({ label: "Save changes", choose: () => void this.save() });
		}

		const list = this.view.select(rows.map(({ label }) => label));
		list.setSelectedIndex(Math.min(this.row, rows.length - 1));
		list.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
			this.row = index;
			rows[index]?.choose();
		});
		this.view.setPalette();
		list.focus();
		this.events.changed(notice);
	}

	private async openModelOptions(kind: "models" | "reasoning"): Promise<void> {
		if (!this.client) return;
		if (this.catalog) {
			try {
				if (kind === "models") this.showModels(this.catalog);
				else this.showReasoning(this.catalog);
				this.events.changed();
			} catch (error) {
				this.showMenu(error);
			}
			return;
		}
		const loadAbort = new AbortController();
		this.loadAbort = loadAbort;
		const signal = AbortSignal.any([this.lifetime.signal, loadAbort.signal]);
		this.step = { kind: "loading" };
		this.showProgress("Loading summary models…");
		this.events.changed();
		try {
			const catalog = await loadAuthenticatedModels(this.client, signal);
			if (signal.aborted) return;
			this.loadAbort = undefined;
			this.catalog = catalog;
			if (kind === "models") this.showModels(catalog);
			else this.showReasoning(catalog);
			this.events.changed();
		} catch (error) {
			if (signal.aborted) return;
			this.loadAbort = undefined;
			this.showMenu(error);
		}
	}

	private showModels(catalog: SummaryModel[]): void {
		this.view.reset(title);
		this.step = {
			kind: "models",
			navigate: showModelPicker(
				this.view,
				this.renderer,
				catalog,
				this.draft.summary?.model,
				({ ref }) => {
					if (ref !== this.draft.summary?.model)
						this.draft = { summary: { model: ref } };
					this.showMenu();
				},
			),
		};
	}

	private showReasoning(catalog: SummaryModel[]): void {
		const summary = this.draft.summary;
		if (!summary) return;
		const model = catalog.find(({ ref }) => ref === summary.model);
		if (!model)
			throw new Error(
				`Summary model ${summary.model} is unavailable. Sign in to its provider in Pi or choose another model.`,
			);
		this.view.reset(title);
		this.view.label("Reasoning");
		const levels: (BoardSummaryReasoning | undefined)[] = [
			undefined,
			...model.reasoning,
		];
		const list = this.view.select(
			levels.map((level) => level ?? automaticReasoning),
		);
		list.setSelectedIndex(Math.max(0, levels.indexOf(summary.reasoning)));
		list.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
			const reasoning = levels[index];
			this.draft = {
				summary:
					reasoning === undefined
						? { model: summary.model }
						: { model: summary.model, reasoning },
			};
			this.showMenu();
		});
		this.step = { kind: "reasoning" };
		this.view.setPalette();
		list.focus();
	}

	private async save(): Promise<void> {
		if (!this.client) return;
		const signal = this.lifetime.signal;
		this.step = { kind: "saving" };
		this.showProgress("Saving Board settings…");
		this.events.changed();
		try {
			const settings = await writeBoardSettings(
				this.client,
				this.draft,
				signal,
			);
			if (signal.aborted) return;
			this.draft = this.saved = settings;
			this.showMenu("Settings saved on Board server.");
		} catch (error) {
			if (!signal.aborted) this.showMenu(error);
		}
	}
}
