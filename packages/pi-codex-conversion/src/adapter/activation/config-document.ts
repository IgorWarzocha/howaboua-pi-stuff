import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	bool,
	compile,
	int,
	lit,
	map,
	nul,
	obj,
	opt,
	str,
	union,
	type Properties,
} from "@earendil-works/pi-schema";
import {
	MAX_NOTEBOOK_HEAP_MIB,
	MIN_NOTEBOOK_HEAP_MIB,
} from "./config-contract.ts";

export const SETTINGS_VERSION = 1;

const section = (fields: Properties) => opt(obj(fields, { open: true }));
const values = (...choices: (string | number)[]) =>
	opt(union(choices.map((choice) => lit(choice))));
const flag = opt(bool());
const string = opt(str());
const shortcuts = {
	backgroundShellToggleShortcut: string,
	backgroundShellPrevShortcut: string,
	backgroundShellNextShortcut: string,
	backgroundShellCloseShortcut: string,
};
const settingsDocument = compile(
	obj(
		{
			settingsVersion: values(0, SETTINGS_VERSION),
			executionMode: values("normal", "code", "ts", "vm", "js", "notebook"),
			toolkitScope: opt(
				union([
					nul(),
					obj(
						{
							mode: values("automatic", "all", "selected"),
							modelOverrides: opt(map(map(union([bool(), nul()])))),
						},
						{ open: true },
					),
				]),
			),
			ui: section({
				toolDetails: values("minimal", "compact", "preview"),
				toolkitStatusLine: opt(union([bool(), nul()])),
				toolRenaming: flag,
				backgroundShellWidget: flag,
				...shortcuts,
				compactTools: opt(
					union([bool(), lit("off"), lit("on"), lit("minimal")]),
				),
				codeModeDetails: flag,
			}),
			prompt: section({
				heavySystemPromptOverwrite: opt(union([bool(), lit("gpt")])),
				currentTimeReminderMinutes: values(0, 30, 60),
			}),
			tools: section({
				autoReasoning: flag,
				viewImageFallback: flag,
				imageDescriptionModel: opt(
					union([obj({ provider: str(), model: str() }), nul()]),
				),
				customRustBinariesDir: string,
				applyPatchOnly: flag,
				viewImageOnly: flag,
			}),
			notebook: section({
				journals: values("off", "week", "on"),
				checkpointCleanup: values("never", "month", "week"),
				maxHeapMiB: opt(
					int({
						minimum: MIN_NOTEBOOK_HEAP_MIB,
						maximum: MAX_NOTEBOOK_HEAP_MIB,
					}),
				),
				plainCommandOutput: flag,
				profile: string,
			}),
		},
		{ open: true },
	),
);

export function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

export function needsConfigUpgrade(document: Record<string, unknown>): boolean {
	return (
		document["settingsVersion"] === undefined ||
		document["settingsVersion"] === 0
	);
}

export function assertWritableConfig(document: Record<string, unknown>): void {
	if (
		!needsConfigUpgrade(document) &&
		document["settingsVersion"] !== SETTINGS_VERSION
	)
		throw new Error(
			"This settings version is not supported. Upgrade Pi Codex Conversion before saving it",
		);
}

export function assertConfigDocument(document: Record<string, unknown>): void {
	if (!settingsDocument.check(document))
		throw new Error(
			"The settings contain invalid values. Check the file before saving it",
		);
}

export function mergeConfigDocument(
	existing: Record<string, unknown>,
	owned: Record<string, unknown>,
): Record<string, unknown> {
	return {
		...existing,
		...Object.fromEntries(
			Object.entries(owned).map(([key, value]) => {
				const previous = Object.hasOwn(existing, key)
					? existing[key]
					: undefined;
				return [
					key,
					isRecord(previous) && isRecord(value)
						? mergeConfigDocument(previous, value)
						: value,
				];
			}),
		),
	};
}

export function writeConfigDocumentAtomic(
	configPath: string,
	document: Record<string, unknown>,
): void {
	const temporaryPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
	mkdirSync(dirname(configPath), { recursive: true });
	try {
		writeFileSync(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, {
			encoding: "utf-8",
			mode: 0o600,
		});
		renameSync(temporaryPath, configPath);
	} finally {
		rmSync(temporaryPath, { force: true });
	}
}
