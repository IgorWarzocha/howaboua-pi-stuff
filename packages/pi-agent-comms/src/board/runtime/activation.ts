import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { BoardNestedParameters } from "../contract.js";
import { createBoardTool } from "../tool.js";
import type { BoardRuntime } from "./coordinator.js";

export async function activateBoard(pi: ExtensionAPI, runtime: BoardRuntime) {
	const tool = createBoardTool(runtime);
	pi.registerTool(tool);
	try {
		const { adaptToolForCodeMode, registerCodeModeExtensionTools } =
			await import("@howaboua/pi-codex-conversion/code-mode");
		const registration = registerCodeModeExtensionTools(
			pi,
			() => [
				adaptToolForCodeMode(
					{ ...tool, parameters: BoardNestedParameters },
					{
						usage: "tools.board()",
						inputOptional: true,
					},
				),
			],
			{ isActive: (ctx) => runtime.enabled(ctx) },
		);
		runtime.setToolRefresh(() => registration.refresh());
		pi.on("session_shutdown", () => registration.unregister());
	} catch (error) {
		if (!isMissingCodeModeModule(error)) throw error;
		if (
			error instanceof Error &&
			"code" in error &&
			error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"
		)
			throw new Error(
				"Update Codex Conversion to use its Code and Notebook board tools",
				{ cause: error },
			);
	}
}

function isMissingCodeModeModule(error: unknown) {
	if (!(error instanceof Error) || !("code" in error)) return false;
	const name = "@howaboua/pi-codex-conversion";
	if (error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED")
		return (
			error.message.includes(name) && error.message.includes("./code-mode")
		);
	if (
		error.code !== "ERR_MODULE_NOT_FOUND" &&
		error.code !== "MODULE_NOT_FOUND"
	)
		return false;
	const missing = error.message.match(
		/Cannot find (?:package|module) ['"]([^'"]+)['"]/,
	)?.[1];
	return missing === name || missing === `${name}/code-mode`;
}
