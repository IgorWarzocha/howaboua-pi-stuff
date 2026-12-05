import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { readLegacyCodexNotesConfig } from "../adapter/activation/config-store.ts";

/** Upgrade admission only. Defer to the toolkit's guard when both are loaded. */
export function registerLegacyNotesGuard(
	pi: ExtensionAPI,
	isToolkitLoaded: () => boolean,
): void {
	const blocked = (ctx: ExtensionContext): boolean => {
		if (isToolkitLoaded()) return false;
		const legacy = readLegacyCodexNotesConfig({
			cwd: ctx.cwd,
			projectTrusted: ctx.isProjectTrusted(),
		});
		if (!legacy) return false;
		let available = false;
		// Projection availability is independent of the user's Notes model whitelist.
		pi.events.emit("pi-notes-compaction:owner:v1", {
			protocol: 1,
			projection: () => {
				available = true;
			},
		});
		if (available) return false;
		const message = `Codex upgrade requires Notes: ${legacy.path} still sets compaction.continuity to "${legacy.continuity}", but Notes is unavailable. No turn will run. Install Agent Comms with "pi install npm:@howaboua/pi-agent-comms", then /reload. If it is already installed, resolve any Notes startup error. To continue without Notes, explicitly set compaction.continuity to "compaction" in that file.`;
		ctx.ui.notify(message, "error");
		if (!ctx.hasUI) console.error(message);
		return true;
	};
	pi.on("input", (_event, ctx) =>
		blocked(ctx) ? { action: "handled" } : undefined,
	);
	pi.on("before_agent_start", (_event, ctx) => {
		// Custom-message kickoffs bypass input. Hook errors alone do not stop Pi.
		if (blocked(ctx)) ctx.abort();
	});
	pi.on("session_before_compact", (_event, ctx) =>
		blocked(ctx) ? { cancel: true } : undefined,
	);
}
