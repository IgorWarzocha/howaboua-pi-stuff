import {
	type ExtensionAPI,
	type ExtensionContext,
	getSettingsListTheme,
} from "@earendil-works/pi-coding-agent";
import {
	Key,
	matchesKey,
	type SettingItem,
	SettingsList,
	truncateToWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
	type BoardMode,
	type BoardScope,
	readBoardSummaryConfig,
	resolveBoardSummaryModel,
	resolvePiBoardServer,
	writeBoardSummarySelection,
} from "../config.js";
import { requestBoardConsolidation } from "../consolidation.js";
import { binding } from "../identity.js";
import type { BoardRuntime } from "../runtime/coordinator.js";

type Action = { id: string; value: string } | "close" | "notes";

const modeLabels: Record<BoardMode, string> = {
	off: "Off",
	on: "Native Pi",
	server: "Server",
};

function labelToMode(value: string): BoardMode {
	if (value === "Native Pi") return "on";
	if (value === "Server") return "server";
	return "off";
}

export async function openBoardSettings(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	board: BoardRuntime,
	tabs = true,
): Promise<"notes" | undefined> {
	if (!ctx.hasUI) {
		ctx.ui.notify("Use /board settings in an interactive session", "warning");
		return;
	}
	let scope: BoardScope = "session";
	let selected = "mode";
	const sessionId = ctx.sessionManager.getSessionId();
	while (true) {
		try {
			const mode = board.mode(ctx);
			const config = readBoardSummaryConfig(ctx.cwd);
			const items: SettingItem[] = [
				{
					id: "mode",
					label: "Mode",
					description:
						"Off, Native Pi (local SQLite owner), or Server (shared HTTP Board server).",
					currentValue: modeLabels[mode],
					values: ["Off", "Native Pi", "Server"],
				},
				{
					id: "scope",
					label: "Scope",
					description: "Where the next Mode change applies.",
					currentValue: scope,
					values: ["session", "folder", "global"],
				},
			];
			if (mode === "on") {
				items.push(
					{
						id: "automatic",
						label: "Automatic summaries",
						description:
							"Summarise threads when they are closed. Applies globally and uses model quota.",
						currentValue: config.automatic ? "on" : "off",
						values: ["off", "on"],
					},
					{
						id: "model",
						label: "Summary model",
						description:
							"Choose Luna or set a custom model in the global Board config.",
						currentValue: config.selection === "luna" ? "Luna" : "Custom",
						values: ["Luna", "Custom"],
					},
					{
						id: "consolidate",
						label: "Consolidate one-off threads",
						description:
							"Ask this session’s agent to move related single-post threads into existing threads without closing threads or deleting posts. Run from the idle root session.",
						currentValue: "select…",
						values: ["select…", "run…"],
					},
				);
			}
			items.push({
				id: "viewer",
				label: mode === "server" ? "Open web viewer" : "Open viewer",
				currentValue: "select…",
				values: ["select…", "open…"],
			});

			const action = await ctx.ui.custom<Action>((tui, theme, _kb, done) => {
				const list = new SettingsList(
					items,
					items.length,
					getSettingsListTheme(),
					(id, value) => done({ id, value }),
					() => done("close"),
					{ enableSearch: false },
				);
				list.selectItem(selected);
				return {
					render(width) {
						const wrap = (text: string) =>
							wrapTextWithAnsi(text, Math.max(1, width - 2)).map(
								(line) => `  ${line}`,
							);
						const rule = theme.fg("accent", "─".repeat(Math.max(0, width)));
						return [
							rule,
							`  ${tabs ? `${theme.fg("dim", "Notes")}  /  ` : ""}${theme.bold("Board")}`,
							"",
							...wrap(board.status(ctx, false)),
							"",
							...list.render(width).slice(0, -2),
							"",
							...wrap(
								`${tabs ? "Tab switch tab · " : ""}↑/↓ select · Enter/Space change · Esc close`,
							).map((line) => theme.fg("dim", line)),
							...wrap("Settings saved immediately").map((line) =>
								theme.fg("dim", line),
							),
							rule,
						].map((line) => truncateToWidth(line, width, ""));
					},
					invalidate: () => list.invalidate(),
					handleInput(data) {
						if (
							tabs &&
							(matchesKey(data, Key.tab) ||
								matchesKey(data, Key.shift(Key.tab)))
						)
							return done("notes");
						list.handleInput(data);
						tui.requestRender();
					},
				};
			});
			if (action === "close") return;
			if (action === "notes") return "notes";
			selected = action.id;
			if (ctx.sessionManager.getSessionId() !== sessionId)
				throw new Error("Session changed; reopen Board settings");
			if (action.id === "scope") {
				if (
					action.value === "session" ||
					action.value === "folder" ||
					action.value === "global"
				)
					scope = action.value;
				continue;
			}
			if (binding(ctx).upstream)
				throw new Error("Change Board settings in the owning root session");
			if (action.id === "mode")
				await board.setMode(ctx, scope, labelToMode(action.value));
			else if (action.id === "automatic")
				board.setAutomaticSummaries(ctx, action.value === "on");
			else if (action.id === "model") {
				writeBoardSummarySelection(
					ctx.cwd,
					action.value === "Luna" ? "luna" : "custom",
				);
				try {
					resolveBoardSummaryModel(ctx.cwd);
				} catch (error) {
					ctx.ui.notify(
						`Custom selected. ${error instanceof Error ? error.message : String(error)}`,
						"warning",
					);
					continue;
				}
				ctx.ui.notify(
					action.value === "Custom"
						? `Board summary model: Custom. Edit board.summary.custom in ${config.path}: set provider, model and reasoning.`
						: "Board summary model: Luna (high).",
					"info",
				);
			} else if (action.id === "consolidate") {
				requestBoardConsolidation(pi, ctx);
				return;
			} else if (action.id === "viewer") {
				if (mode === "server") {
					const server = resolvePiBoardServer(ctx.sessionManager.getCwd());
					if (!server)
						throw new Error(
							"Comms server is not configured. Run `agent-comms setup`.",
						);
					const fragment = new URLSearchParams();
					if (server.token) fragment.set("view", server.token);
					if (server.boardId) fragment.set("board", server.boardId);
					const hash = fragment.toString();
					const { openBoardUrl } = await import("../viewer/index.js");
					await openBoardUrl(
						pi,
						ctx,
						`${server.url}/${hash ? `#${hash}` : ""}`,
					);
					continue;
				}
				const { openBoardViewer } = await import("../viewer/index.js");
				await openBoardViewer(pi, ctx, (context, sessionName) => {
					const own = binding(context);
					if (own.upstream)
						throw new Error(
							"Open /board in the owning root session to view this shared board",
						);
					return {
						sessionId: own.sessionId,
						sessionName: sessionName ?? null,
						boardId: own.boardId,
						folder: own.ownerFolder,
						databasePath: own.databasePath,
					};
				});
			}
		} catch (error) {
			ctx.ui.notify(
				error instanceof Error ? error.message : String(error),
				"error",
			);
			return;
		}
	}
}
