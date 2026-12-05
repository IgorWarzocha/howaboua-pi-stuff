import {
	DEFAULT_EXECUTION_MODE,
	type ExecutionMode,
} from "./execution-mode.ts";
import type { ModelScopeMode, ModelScopeOverrides } from "./model-scope.ts";

export type ToolDetailsMode = "minimal" | "compact" | "preview";
export const MIN_NOTEBOOK_HEAP_MIB = 256;
export const MAX_NOTEBOOK_HEAP_MIB = 65_536;

export interface ImageDescriptionModel {
	provider: string;
	model: string;
}

export interface CodexConversionConfig {
	executionMode: ExecutionMode;
	prompt: {
		heavySystemPromptOverwrite: boolean;
		currentTimeReminderMinutes: 0 | 30 | 60;
	};
	scope: {
		mode: ModelScopeMode;
		modelOverrides: ModelScopeOverrides;
	};
	tools: {
		autoReasoning: boolean;
		customRustBinariesDir: string;
		viewImageFallback: boolean;
		/** Global only. Absent requires selecting a vision model; null marks an invalid selection. */
		imageDescriptionModel?: ImageDescriptionModel | null | undefined;
	};
	ui: {
		statusLine: boolean;
		toolRenaming: boolean;
		toolDetails: ToolDetailsMode;
		backgroundShellWidget: boolean;
		backgroundShellToggleShortcut: string;
		backgroundShellPrevShortcut: string;
		backgroundShellNextShortcut: string;
		backgroundShellCloseShortcut: string;
	};
	notebook: {
		maxHeapMiB: number;
		plainCommandOutput: boolean;
		profile?: string | undefined;
	};
}

export const DEFAULT_CODEX_CONVERSION_CONFIG: CodexConversionConfig = {
	executionMode: DEFAULT_EXECUTION_MODE,
	prompt: { heavySystemPromptOverwrite: false, currentTimeReminderMinutes: 0 },
	scope: { mode: "all", modelOverrides: {} },
	tools: {
		autoReasoning: false,
		customRustBinariesDir: "",
		viewImageFallback: false,
	},
	ui: {
		statusLine: true,
		toolRenaming: true,
		toolDetails: "compact",
		backgroundShellWidget: true,
		backgroundShellToggleShortcut: "alt+w",
		backgroundShellPrevShortcut: "alt+q",
		backgroundShellNextShortcut: "alt+e",
		backgroundShellCloseShortcut: "alt+r",
	},
	notebook: {
		maxHeapMiB: 4_096,
		plainCommandOutput: true,
	},
};
