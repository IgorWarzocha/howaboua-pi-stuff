import { join } from "node:path";
import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { CommsFeature } from "../guidance.js";
import type { OpenSettings } from "../settings-navigation.js";
import { commsSettingsPath } from "../settings-file.js";
import type { NotesRuntime } from "./index.js";
import {
	admitSessionCleanup,
	previousCleanupFailure,
} from "./session-pruning-exit.mjs";
import { cleanupStatus } from "./session-pruning-state.mjs";
import {
	legacyNotesConfigured,
	loadNotesSettings,
	modelIsActive,
	type NotesSettings,
	notesDataDir,
	writeSettings,
} from "./settings.js";
import type { NotesSettingsOwner } from "./settings-command.js";
import type { NotesStore } from "./store.js";

/** Dormant sessions need only settings; saved continuity still owns its history cuts. */
function hasSavedContinuity(ctx: ExtensionContext): boolean {
	return ctx.sessionManager.getEntries().some((entry) => {
		if (entry.type === "custom" || entry.type === "custom_message")
			return (
				entry.customType.startsWith("notes-compaction:") ||
				[
					"codex-context-agent",
					"codex-context-backend",
					"codex-context-note",
					"codex-context-note-snapshot",
					"codex-context-window",
					"codex-context-tree-archive",
					"codex-note-save-marker",
				].includes(entry.customType)
			);
		return (
			entry.type === "compaction" &&
			entry.details !== null &&
			typeof entry.details === "object" &&
			"pi-notes-compaction/window-checkpoint" in entry.details
		);
	});
}

export function createNotesFeature(
	pi: ExtensionAPI,
	openSettings?: OpenSettings,
): CommsFeature {
	let settings: NotesSettings | undefined;
	let runtime: NotesRuntime | undefined;
	let loading: Promise<NotesRuntime> | undefined;
	let store: NotesStore | undefined;
	let storage: Promise<NotesStore> | undefined;
	let closed = false;
	let staleOpening = false;
	let releaseCleanupOwner: (() => void) | undefined;
	const admit = async (ctx: ExtensionContext) => {
		if (releaseCleanupOwner) return !staleOpening;
		let reason: string | undefined;
		try {
			const claim = await admitSessionCleanup(
				ctx.sessionManager.getSessionFile(),
				ctx.sessionManager.getSessionId(),
				ctx.sessionManager.getHeader(),
			);
			releaseCleanupOwner = claim?.release;
			if (claim?.stale)
				reason =
					"This session was cleaned while Pi was opening it. Restart Pi to load its saved tree safely.";
		} catch (error) {
			reason = `Pi could not safely open this session: ${String(error)}. Resolve the problem and restart Pi.`;
		}
		if (!reason) return true;
		staleOpening = true;
		console.error(reason);
		ctx.ui.notify(reason, "error");
		if (ctx.mode === "rpc") {
			// RPC honours startup shutdown after attaching input. Returning lets it
			// reach that check before accepting normal commands.
			ctx.shutdown();
			return false;
		}
		if (ctx.mode === "tui") ctx.shutdown();
		else {
			// Released print/json mode installs graceful SIGTERM handling before
			// session_start, but does not bind the documented ctx.shutdown action.
			process.kill(process.pid, "SIGTERM");
		}
		// Do not finish binding or start an initial prompt/tree while exiting.
		await new Promise<never>(() => {});
	};
	const ensureStore = () =>
		(storage ??= (async () => {
			const { NotesStore } = await import("./store.js");
			if (closed) throw new Error("Session changed; reopen Notes settings");
			return (store = new NotesStore(join(notesDataDir(), "notes.sqlite")));
		})());
	const ensure = (ctx: ExtensionContext): Promise<NotesRuntime> => {
		if (loading) return loading;
		loading = (async () => {
			const { createNotesRuntime } = await import("./index.js");
			if (closed) throw new Error("Session changed; reopen Notes settings");
			runtime = await createNotesRuntime(pi, await ensureStore());
			if (closed) throw new Error("Session changed; reopen Notes settings");
			await runtime.start(ctx, settings);
			return runtime;
		})();
		return loading;
	};
	const owner: NotesSettingsOwner = {
		get settings() {
			if (!settings)
				throw new Error(
					"Notes settings are unavailable; fix the settings file and reload Pi",
				);
			return settings;
		},
		get runtime() {
			return runtime;
		},
		async save(value, ctx) {
			if (runtime) runtime.activation.save(value, ctx);
			else writeSettings(value);
			settings = value;
			if (!runtime && modelIsActive(value, ctx.model)) await ensure(ctx);
		},
		start: ensure,
	};
	const open = async (
		ctx: ExtensionCommandContext,
		initial: "notes" | "roles" = "notes",
	) => {
		const { createNotesSettings } = await import("./settings-command.js");
		return createNotesSettings(
			owner,
			await ensureStore(),
			commsSettingsPath(),
			Boolean(openSettings),
		)(ctx, initial);
	};
	const routeSettings: OpenSettings =
		openSettings ??
		(async (ctx) => {
			await open(ctx);
		});
	pi.on("session_start", async (_event, ctx) => {
		if (!(await admit(ctx))) return;
		const file = ctx.sessionManager.getSessionFile();
		if (file) {
			try {
				const error = previousCleanupFailure(
					cleanupStatus(file, notesDataDir()),
					ctx.sessionManager.getSessionId(),
				);
				if (error) ctx.ui.notify(error, "warning");
			} catch (error) {
				ctx.ui.notify(
					`Previous session cleanup status could not be read: ${String(error)}. Check Notes storage permissions and retry.`,
					"warning",
				);
			}
		}
		try {
			settings = loadNotesSettings(ctx);
			if (
				modelIsActive(settings, ctx.model) ||
				hasSavedContinuity(ctx) ||
				legacyNotesConfigured(ctx)
			)
				await ensure(ctx);
		} catch (error) {
			ctx.ui.notify(
				`Notes continuity inactive: ${error instanceof Error ? error.message : String(error)}`,
				"warning",
			);
		}
	});
	pi.on("agent_settled", async (_event, ctx) => {
		// A brand-new session has no JSONL file until its first persisted turn.
		await admit(ctx);
	});
	pi.on("model_select", async (_event, ctx) => {
		if (!runtime && settings && modelIsActive(settings, ctx.model))
			await ensure(ctx);
	});
	pi.on("session_shutdown", (event) => {
		closed = true;
		if (event.reason !== "quit") {
			releaseCleanupOwner?.();
			releaseCleanupOwner = undefined;
		}
		store?.close();
	});
	pi.registerCommand("notes", {
		description: "Manage local notes, server storage, and context rollover",
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			const [subcommand, value] = trimmed.split(/\s+/);
			if (subcommand === "storage") {
				if (value === undefined && settings) {
					ctx.ui.notify(`Notes storage: ${settings.storage}`, "info");
					return;
				}
				if (value !== "local" && value !== "server") {
					ctx.ui.notify("Usage: /notes storage <local|server>", "warning");
					return;
				}
				const current = settings ?? loadNotesSettings(ctx);
				await owner.save({ ...current, storage: value }, ctx);
				ctx.ui.notify(`Notes storage set to ${value}.`, "info");
				return;
			}
			if (trimmed) {
				ctx.ui.notify(
					"Use /notes to open settings, or /notes storage <local|server>.",
					"info",
				);
				return;
			}
			await routeSettings(ctx, "notes");
		},
	});
	pi.registerCommand("roles", {
		description: "View agent roles",
		handler: async (args, ctx) => {
			if (args.trim()) {
				ctx.ui.notify("Use /roles to view roles.", "info");
				return;
			}
			const next = await open(ctx, "roles");
			if (next) await routeSettings(ctx, next);
		},
	});
	return {
		enabled: () => runtime?.lifecycle.active ?? false,
		async openSettings(ctx) {
			return open(ctx);
		},
	};
}
