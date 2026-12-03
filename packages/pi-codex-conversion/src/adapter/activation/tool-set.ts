import type { ExecutionMode } from "./execution-mode.ts";
import type { AdapterState } from "./state.ts";

export const STATUS_KEY = "codex-adapter";
export const REPLACED_PI_TOOL_NAMES = ["read", "bash", "edit", "write"];

export const SHELL_ADAPTER_TOOL_NAMES = ["exec_command", "write_stdin"];
export const APPLY_PATCH_TOOL_NAME = "apply_patch";
export const CORE_ADAPTER_TOOL_NAMES = [
	...SHELL_ADAPTER_TOOL_NAMES,
	APPLY_PATCH_TOOL_NAME,
];
export const EXEC_TOOL_NAMES = ["exec", "wait"];
export const TS_NOTEBOOK_TOOL_NAMES = [...EXEC_TOOL_NAMES, "notebook"];
export const VIEW_IMAGE_TOOL_NAME = "view_image";
export const NESTED_ADAPTER_TOOL_NAMES = [
	...CORE_ADAPTER_TOOL_NAMES,
	VIEW_IMAGE_TOOL_NAME,
	"change_reasoning",
	"models",
];

export function hiddenCodeModeToolNames(
	state: AdapterState,
	active: readonly string[],
): readonly string[] {
	return hasActiveExecTools(state.appliedRuntimeKind, active)
		? (state.hiddenCodeModeToolNames ?? [])
		: [];
}

export function hasActiveExecTools(
	kind: ExecutionMode | "inactive" | undefined,
	active: readonly string[],
): boolean {
	if (kind !== "code" && kind !== "vm" && kind !== "ts") return false;
	const required = kind === "ts" ? TS_NOTEBOOK_TOOL_NAMES : EXEC_TOOL_NAMES;
	return required.every((name) => active.includes(name));
}
