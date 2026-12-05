import type { CodexConversionConfig } from "./config.ts";
import type { ExecutionMode } from "./execution-mode.ts";
import type { BindingStatusKind } from "../binding-status.ts";

export interface AdapterState {
	enabled: boolean;
	availableToolNames?: string[] | undefined;
	adapterOwnedToolNames?: string[] | undefined;
	codeModeExtensionToolNames?: string[] | undefined;
	/** Managed names whose provider gates passed at the last projection refresh. */
	activeCodeModeExtensionToolNames?: string[] | undefined;
	/** Last adapter policy and output, used to distinguish external loadout edits. */
	appliedRuntimeKind?: ExecutionMode | undefined;
	appliedRuntimeToolNames?: string[] | undefined;
	appliedActiveToolNames?: string[] | undefined;
	previousToolNames?: string[] | undefined;
	/** Selection to reapply when returning from an out-of-scope model. Tree restore supersedes it. */
	suspendedNestedToolNames?: string[] | undefined;
	hiddenCodeModeToolNames?: readonly string[] | undefined;
	config: CodexConversionConfig;
	executionMode: ExecutionMode;
	bindingStatus?: { kind: BindingStatusKind; id: string } | undefined;
}
