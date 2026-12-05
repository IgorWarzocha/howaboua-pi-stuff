import { randomUUID } from "node:crypto";
import {
	type CliRenderer,
	InputRenderable,
	InputRenderableEvents,
	type KeyEvent,
	TextareaRenderable,
} from "@opentui/core";
import { singleLine } from "./content.ts";
import { FormView } from "./form-view.ts";
import type { Palette } from "./palette.ts";
import type { BoardServerClient } from "./servers.ts";
import type { ThreadTarget } from "./thread-client.ts";

export type ComposeOperation =
	| {
			kind: "post";
			client: BoardServerClient;
			boardId: string;
			defaultChannel: string;
	  }
	| {
			kind: "reply";
			target: ThreadTarget;
	  };

export interface ComposeResult {
	kind: "posted" | "replied";
	threadId: string;
	channel: string;
}

type ComposeMode =
	| { step: "channel"; input: InputRenderable }
	| { step: "body"; editor: TextareaRenderable }
	| { step: "saving" };

export class ComposeForm {
	readonly view: FormView;
	private readonly lifetime = new AbortController();
	private readonly invocationId = randomUUID();
	private saveAbort: AbortController | undefined;
	private restoreSaving: (() => void) | undefined;
	private mode: ComposeMode = { step: "saving" };
	private channel: string;
	private draft = "";
	private readonly renderer: CliRenderer;
	private readonly palette: Palette;
	private readonly author: string | undefined;
	private readonly operation: ComposeOperation;
	private readonly events: {
		changed: (error?: unknown) => void;
		cancel: () => void;
		saved: (result: ComposeResult) => void;
	};

	constructor(
		renderer: CliRenderer,
		operation: ComposeOperation,
		palette: Palette,
		author: string | undefined,
		events: ComposeForm["events"],
	) {
		this.renderer = renderer;
		this.operation = operation;
		this.palette = palette;
		this.author = author;
		this.events = events;
		this.channel =
			operation.kind === "post"
				? operation.defaultChannel || "general"
				: operation.target.channel;
		this.view = new FormView(renderer, palette);
		if (operation.kind === "post") this.showChannel();
		else this.showBody();
	}

	get shortcuts(): string {
		switch (this.mode.step) {
			case "channel":
				return "↵ Next   Esc Cancel";
			case "body":
				return `Ctrl+S ${this.operation.kind === "post" ? "Post thread" : "Reply"}   Esc ${this.operation.kind === "post" ? "Channel" : "Cancel"}`;
			case "saving":
				return "Esc Cancel";
		}
	}

	handleKey(key: KeyEvent): void {
		if (key.ctrl || key.meta || key.option || key.super) return;
		if (key.name !== "escape") return;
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
		if (this.mode.step === "body" && this.operation.kind === "post") {
			this.draft = this.mode.editor.plainText;
			this.showChannel();
			this.events.changed();
			return;
		}
		this.events.cancel();
	}

	destroy(): void {
		this.saveAbort?.abort();
		this.lifetime.abort();
		this.view.box.destroyRecursively();
	}

	private styleInput(input: InputRenderable): void {
		input.textColor = this.palette.body;
		input.focusedTextColor = this.palette.body;
		input.backgroundColor = this.palette.selection;
		input.focusedBackgroundColor = this.palette.selection;
		input.placeholderColor = this.palette.muted;
		input.cursorColor = this.palette.accents.discussion;
	}

	private showChannel(): void {
		this.view.reset("New thread · Channel");
		this.view.label("Channel");
		const input = new InputRenderable(this.renderer.root.ctx, {
			value: this.channel,
			maxLength: 64,
			width: "100%",
			placeholder: "general",
		});
		this.styleInput(input);
		this.view.body.add(input);
		this.mode = { step: "channel", input };
		this.view.setPalette();
		input.on(InputRenderableEvents.ENTER, () => {
			const next = input.value.trim();
			if (!next) {
				this.events.changed(new Error("Enter a channel name."));
				return;
			}
			this.channel = next;
			this.showBody();
			this.events.changed();
		});
		input.focus();
	}

	private showBody(): void {
		if (this.operation.kind === "post") {
			this.view.reset(`New thread · #${this.channel}`);
		} else {
			this.view.reset(`Reply · #${this.operation.target.channel}`);
			const preview = singleLine(this.operation.target.preview);
			if (preview) this.view.label(preview, false);
		}
		this.view.label("Message");
		const editor = new TextareaRenderable(this.renderer.root.ctx, {
			initialValue: this.draft,
			wrapMode: "word",
			flexGrow: 1,
			minHeight: 1,
			keyBindings: [{ name: "s", ctrl: true, action: "submit" }],
			onSubmit: () => this.submit(),
		});
		this.view.body.add(editor);
		this.mode = { step: "body", editor };
		this.view.setPalette();
		editor.focus();
		editor.gotoBufferEnd();
	}

	private submit(): void {
		if (this.mode.step !== "body") return;
		const text = this.mode.editor.plainText;
		this.draft = text;
		if (
			!text.trim() ||
			!text.isWellFormed() ||
			Buffer.byteLength(text) > 65536
		) {
			this.events.changed(
				new Error("Enter a message of 1 to 65536 UTF-8 bytes."),
			);
			return;
		}
		if (this.operation.kind === "post") {
			const { client, boardId } = this.operation;
			const channel = this.channel;
			void this.save(
				"New thread",
				`Posting to #${channel}…`,
				async (signal) => {
					const result = await client.call(
						boardId,
						{ action: "post", channel, text },
						this.author,
						this.invocationId,
						signal,
					);
					const threadId = result["thread_id"];
					if (typeof threadId !== "string" || !threadId)
						throw new Error("Server returned an invalid post receipt.");
					return { kind: "posted", threadId, channel };
				},
				() => this.showBody(),
			);
			return;
		}
		const { target } = this.operation;
		void this.save(
			"Reply",
			`Replying in #${target.channel}…`,
			async (signal) => {
				await target.client.call(
					target.boardId,
					{ action: "reply", thread: target.threadId, text },
					this.author,
					this.invocationId,
					signal,
				);
				return {
					kind: "replied",
					threadId: target.threadId,
					channel: target.channel,
				};
			},
			() => this.showBody(),
		);
	}

	private async save(
		heading: string,
		progress: string,
		run: (signal: AbortSignal) => Promise<ComposeResult>,
		restore: () => void,
	): Promise<void> {
		const saveAbort = new AbortController();
		this.saveAbort = saveAbort;
		this.restoreSaving = restore;
		const signal = AbortSignal.any([this.lifetime.signal, saveAbort.signal]);
		this.view.reset(heading);
		this.view.label(progress);
		this.mode = { step: "saving" };
		this.view.setPalette();
		this.events.changed();
		let result: ComposeResult;
		try {
			result = await run(signal);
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
