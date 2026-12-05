import type { UnifiedExecResult } from "./session-manager.ts";

export const SHELL_COMPLETION_GUIDANCE =
	"Shell exits are reported automatically, even when idle. For finite work, continue independently or end the turn and resume on the report. Do not poll for exit.";

export function formatShellControlGuidance(nested = false): string {
	const tool = nested ? "tools.write_stdin" : "write_stdin";
	return `${tool}: read output if unexpectedly slow, send input if needed, or stop a persistent shell when done with its session_id and terminate: true.`;
}

export function formatRunningShellGuidance(
	sessionId: number,
	nested = false,
): string {
	return `Session ${sessionId} running. ${SHELL_COMPLETION_GUIDANCE} ${formatShellControlGuidance(nested)}${nested ? " This is a process ID, not a wait cell_id." : ""}`;
}

export function formatUnifiedExecResult(result: UnifiedExecResult): string {
	const sections: string[] = [];

	if (result.exit_code !== undefined) {
		sections.push(`Exit code: ${result.exit_code}`);
	}
	if (result.session_id !== undefined) {
		sections.push(formatRunningShellGuidance(result.session_id));
	}
	if (result.truncated) {
		sections.push(
			`[Output truncated${result.original_token_count === undefined ? "" : `; original token count: ${result.original_token_count}`}]`,
		);
	}

	sections.push("Output:");
	sections.push(result.output);

	return sections.join("\n");
}
