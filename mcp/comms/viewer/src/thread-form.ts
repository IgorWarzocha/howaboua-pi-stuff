import { randomUUID } from "node:crypto";
import {
	type CliRenderer,
	InputRenderable,
	InputRenderableEvents,
	type KeyEvent,
	SelectRenderableEvents,
	TextareaRenderable,
} from "@opentui/core";
import { singleLine } from "./content.ts";
import { FormView } from "./form-view.ts";
import { showModelPicker } from "./model-picker.ts";
import type { Palette } from "./palette.ts";
import {
	loadAuthenticatedModels,
	readBoardSettings,
	type SummaryModel,
} from "./summary-client.ts";
import {
	type StatusAction,
	statusActionLabel,
	statusActions,
} from "./thread-actions.ts";
import {
	changeThreadQueue,
	deleteThread,
	setThreadStatus,
	type ThreadActionResult,
	type ThreadTarget,
} from "./thread-client.ts";

type FormMode =
	| { step: "status" }
	| { step: "loading" }
	| { step: "model-source" }
	| { step: "models"; navigate: (key: KeyEvent) => void }
	| { step: "comment"; editor: TextareaRenderable }
	| { step: "delete" }
	| { step: "saving" };

export type ThreadOperation = "status" | "delete";
type ModelSelection =
	| { kind: "board"; ref: string }
	| { kind: "override"; ref: string };

export class ThreadForm {
	readonly view: FormView;
	private readonly lifetime = new AbortController();
	private readonly deleteInvocationId = randomUUID();
	private statusInvocationId = randomUUID();
	private saveAbort: AbortController | undefined;
	private restoreSaving: (() => void) | undefined;
	private mode: FormMode = { step: "status" };
	private choice: StatusAction = { action: "set_status", status: "completed" };
	private readonly author: string | undefined;
	private catalog: SummaryModel[] = [];
	private boardModel: string | undefined;
	private model: ModelSelection | undefined;
	private draft = "";
	private readonly renderer: CliRenderer;
	private readonly target: ThreadTarget;
	private readonly events: {
		changed: (error?: unknown) => void;
		cancel: () => void;
		saved: (result: ThreadActionResult) => void;
	};

	constructor(
		renderer: CliRenderer,
		target: ThreadTarget,
		palette: Palette,
		author: string | undefined,
		operation: ThreadOperation,
		events: ThreadForm["events"],
	) {
		this.renderer = renderer;
		this.target = target;
		this.events = events;
		this.author = author;
		this.view = new FormView(renderer, palette);
		if (operation === "status") this.showStatus();
		else this.showDelete();
	}

	get shortcuts(): string {
		switch (this.mode.step) {
			case "status":
				return "↑↓ Status   ↵ Select   Esc Cancel";
			case "loading":
				return "Esc Cancel";
			case "model-source":
				return "↑↓ Model   ↵ Select   Esc Cancel";
			case "models":
				return `↑↓ Model   ↵ Select   Esc ${this.boardModel || this.choice.action === "set_status" ? "Back" : "Cancel"}`;
			case "comment":
				return `Ctrl+S ${statusActionLabel(this.choice)}   Esc ${this.model || (this.choice.action === "set_status" && this.choice.status !== "open") ? "Models" : "Cancel"}`;
			case "delete":
				return "↵ Delete permanently   Esc Cancel";
			case "saving":
				return "Esc Cancel";
		}
	}

	handleKey(key: KeyEvent): void {
		if (key.ctrl || key.meta || key.option || key.super) return;
		if (key.name === "escape") {
			key.preventDefault();
			if (this.mode.step === "saving") {
				this.saveAbort?.abort();
				this.saveAbort = undefined;
				const restore = this.restoreSaving;
				this.restoreSaving = undefined;
				restore?.();
				this.events.changed();
				return;
			}
			if (
				this.mode.step === "comment" &&
				(this.model ||
					(this.choice.action === "set_status" &&
						this.choice.status !== "open"))
			) {
				this.draft = this.mode.editor.plainText;
				if (!this.model) this.showNoBoardModel();
				else if (this.model.kind === "board" && this.boardModel)
					this.showModelSource(this.boardModel);
				else this.showModels();
				this.events.changed();
			} else if (
				this.mode.step === "models" &&
				(this.boardModel || this.choice.action === "set_status")
			) {
				if (this.boardModel) this.showModelSource(this.boardModel);
				else this.showNoBoardModel();
				this.events.changed();
			} else this.events.cancel();
		} else if (this.mode.step === "models") this.mode.navigate(key);
	}

	destroy(): void {
		this.saveAbort?.abort();
		this.lifetime.abort();
		this.view.box.destroyRecursively();
	}

	private reset(heading: string): void {
		this.view.reset(`${heading} · #${this.target.channel}`);
	}

	private showStatus(): void {
		this.reset("Thread status");
		const choices = statusActions(this.target);
		const list = this.view.select(choices.map(statusActionLabel));
		this.mode = { step: "status" };
		list.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
			const choice = choices[index];
			if (!choice) return;
			this.choice = choice;
			this.statusInvocationId = randomUUID();
			this.model = undefined;
			this.beginStatus();
		});
		this.view.setPalette();
		list.focus();
	}

	private beginStatus(): void {
		const choice = this.choice;
		if (choice.action === "cancel_queue" || choice.action === "retry_queue") {
			const retry = choice.action === "retry_queue";
			void this.save(
				retry ? "queued" : "queue cancelled",
				statusActionLabel(choice),
				retry ? "Queueing another attempt…" : "Cancelling queued closure…",
				(signal) => changeThreadQueue(this.target, this.author, choice, signal),
				() => this.showStatus(),
			);
		} else if (choice.action === "set_status" && choice.status === "open") {
			this.showComment();
			this.events.changed();
		} else void this.loadModelSource();
	}

	private showLoadingModels(message: string): void {
		this.reset(statusActionLabel(this.choice));
		this.view.label(message);
		this.mode = { step: "loading" };
		this.view.setPalette();
		this.events.changed();
	}

	private async loadModelSource(): Promise<void> {
		this.showLoadingModels("Loading Board settings…");
		const signal = this.lifetime.signal;
		try {
			const { summary } = await readBoardSettings(this.target.client, signal);
			if (signal.aborted) return;
			this.boardModel = summary?.model;
			if (this.boardModel) {
				this.showModelSource(this.boardModel);
				this.events.changed();
			} else if (this.choice.action === "set_status") {
				this.showNoBoardModel();
				this.events.changed();
			} else await this.loadModels();
		} catch (error) {
			if (signal.aborted) return;
			this.showStatus();
			this.events.changed(error);
		}
	}

	private showModelSource(ref: string): void {
		this.reset(statusActionLabel(this.choice));
		const list = this.view.select([
			`Use Board settings: ${ref}`,
			"Choose another model",
		]);
		this.mode = { step: "model-source" };
		list.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
			if (index === 0) {
				this.model = { kind: "board", ref };
				this.showComment();
				this.events.changed();
			} else if (index === 1) void this.loadModels();
		});
		this.view.setPalette();
		list.focus();
	}

	private showNoBoardModel(): void {
		this.reset(statusActionLabel(this.choice));
		const list = this.view.select([
			"Close without summary",
			"Choose a summary model",
		]);
		this.mode = { step: "model-source" };
		list.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
			if (index === 0) {
				this.model = undefined;
				this.showComment();
				this.events.changed();
			} else if (index === 1) void this.loadModels();
		});
		this.view.setPalette();
		list.focus();
	}

	private async loadModels(): Promise<void> {
		if (this.catalog.length) {
			this.showModels();
			this.events.changed();
			return;
		}
		this.showLoadingModels("Loading summary models from Board server…");
		const signal = this.lifetime.signal;
		try {
			const catalog = await loadAuthenticatedModels(this.target.client, signal);
			if (signal.aborted) return;
			this.catalog = catalog;
			this.showModels();
			this.events.changed();
		} catch (error) {
			if (signal.aborted) return;
			if (this.boardModel) this.showModelSource(this.boardModel);
			else if (this.choice.action === "set_status") this.showNoBoardModel();
			else this.showStatus();
			this.events.changed(error);
		}
	}

	private showModels(): void {
		this.reset(statusActionLabel(this.choice));
		this.mode = {
			step: "models",
			navigate: showModelPicker(
				this.view,
				this.renderer,
				this.catalog,
				this.model?.ref ?? this.boardModel,
				({ ref }) => {
					this.model = { kind: "override", ref };
					this.showComment();
					this.events.changed();
				},
			),
		};
	}

	private showComment(): void {
		this.reset(statusActionLabel(this.choice));
		if (this.model)
			this.view.label(
				this.model.kind === "board"
					? `Board settings: ${singleLine(this.model.ref)}`
					: singleLine(this.model.ref),
			);
		this.view.label("Comment");
		const editor = new TextareaRenderable(this.renderer.root.ctx, {
			initialValue: this.draft,
			wrapMode: "word",
			flexGrow: 1,
			minHeight: 1,
			keyBindings: [{ name: "s", ctrl: true, action: "submit" }],
			onSubmit: () => this.saveStatus(),
		});
		this.view.body.add(editor);
		this.mode = { step: "comment", editor };
		this.view.setPalette();
		editor.focus();
		editor.gotoBufferEnd();
	}

	private saveStatus(): void {
		if (this.mode.step !== "comment") return;
		const choice = this.choice;
		const model = this.model?.kind === "override" ? this.model.ref : undefined;
		const comment = this.mode.editor.plainText;
		this.draft = comment;
		if (
			!comment.trim() ||
			!comment.isWellFormed() ||
			Buffer.byteLength(comment) > 65536
		) {
			this.events.changed(
				new Error("Enter a comment of 1 to 65536 UTF-8 bytes."),
			);
			return;
		}
		if (choice.action === "queue_thread") {
			void this.save(
				"queued",
				statusActionLabel(choice),
				"Queueing closure…",
				(signal) =>
					changeThreadQueue(
						this.target,
						this.author,
						{ ...choice, comment, model },
						signal,
					),
				() => this.showComment(),
			);
			return;
		}
		if (choice.action !== "set_status") return;
		void this.save(
			choice.status,
			statusActionLabel(choice),
			this.model
				? "Generating a summary and saving thread status…"
				: choice.status === "open"
					? "Reopening thread…"
					: "Saving thread status…",
			(signal) =>
				setThreadStatus(
					this.target,
					choice.status,
					this.author,
					comment,
					model,
					this.statusInvocationId,
					signal,
				),
			() => this.showComment(),
		);
	}

	private showDelete(): void {
		this.reset("Delete thread");
		const preview = singleLine(this.target.preview);
		if (preview) this.view.label(preview, false);
		this.view.label(
			"This permanently deletes the thread, all replies and any saved summary.",
		);
		this.view.label("Type delete to confirm.");
		const input = new InputRenderable(this.renderer.root.ctx, {
			maxLength: 16,
			width: "100%",
		});
		this.view.body.add(input);
		this.mode = { step: "delete" };
		input.on(InputRenderableEvents.ENTER, () => {
			if (input.value !== "delete") {
				this.events.changed(new Error("Type delete exactly to confirm."));
				return;
			}
			void this.save(
				"deleted",
				"Delete thread",
				"Deleting thread…",
				(signal) =>
					deleteThread(
						this.target,
						this.author,
						this.deleteInvocationId,
						signal,
					),
				() => this.showDelete(),
			);
		});
		this.view.setPalette();
		input.focus();
	}

	private async save(
		result: ThreadActionResult,
		heading: string,
		progress: string,
		run: (signal: AbortSignal) => Promise<void>,
		restore: () => void,
	): Promise<void> {
		const saveAbort = new AbortController();
		this.saveAbort = saveAbort;
		this.restoreSaving = restore;
		const signal = AbortSignal.any([this.lifetime.signal, saveAbort.signal]);
		this.reset(heading);
		this.view.label(progress);
		this.mode = { step: "saving" };
		this.view.setPalette();
		this.events.changed();
		try {
			await run(signal);
		} catch (error) {
			if (signal.aborted) return;
			this.saveAbort = undefined;
			this.restoreSaving = undefined;
			restore();
			this.events.changed(error);
			return;
		}
		if (!signal.aborted) {
			this.saveAbort = undefined;
			this.restoreSaving = undefined;
			this.events.saved(result);
		}
	}
}
