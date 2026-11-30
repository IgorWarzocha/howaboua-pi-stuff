import type { ToolDetailsMode } from "./config-contract.ts";
import { normalizeOptionalString } from "./config-values.ts";

export { isObject } from "./config-values.ts";

export function normalizeToolDetailsMode(
	value: unknown,
): ToolDetailsMode | undefined {
	return value === "minimal" || value === "compact" || value === "preview"
		? value
		: undefined;
}

export function resolveLegacyToolDetails(
	compact: unknown,
	details: unknown,
): ToolDetailsMode {
	if (compact === "minimal") return "minimal";
	if (details === true && compact !== "on" && compact !== true)
		return "preview";
	return "compact";
}

export function normalizeProviderList(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return [
		...new Set(
			value
				.filter((entry): entry is string => typeof entry === "string")
				.map((entry) => entry.trim().toLowerCase())
				.filter(Boolean),
		),
	];
}

export function normalizeCustomRustBinariesDir(value: unknown): string {
	return normalizeOptionalString(value) ?? "";
}
