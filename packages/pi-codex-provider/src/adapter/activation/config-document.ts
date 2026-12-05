import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import {
	bool,
	compile,
	lit,
	map,
	nul,
	obj,
	opt,
	union,
	type Properties,
} from "@earendil-works/pi-schema";
import { isObject } from "./config-values.ts";
import { RESPONSES_VERBOSITY_SCOPES } from "./config-contract.ts";

const SETTINGS_VERSION = 1;
const section = (fields: Properties) => opt(obj(fields, { open: true }));
const values = (...choices: (string | number)[]) =>
	opt(union(choices.map((choice) => lit(choice))));
const flag = opt(bool());
const speed = union([bool(), lit("ultrafast")]);
const settingsDocument = compile(
	obj(
		{
			settingsVersion: opt(lit(SETTINGS_VERSION)),
			scope: section({ modelOverrides: opt(map(map(union([bool(), nul()])))) }),
			ui: section({ statusLine: flag }),
			compaction: section({
				method: values("pi", "v2", "both"),
				v2UserMessageRetention: values(16, 32, 64),
			}),
			openai: section({
				fast: opt(
					union([
						speed,
						obj(
							{
								astra: opt(speed),
								sol: opt(speed),
								terra: opt(speed),
								luna: opt(speed),
								other: opt(speed),
							},
							{ open: true },
						),
					]),
				),
				daybreak: flag,
				verbosity: values("low", "medium", "high"),
				verbosityScope: values(...RESPONSES_VERBOSITY_SCOPES),
				lunaCacheKeepaliveMinutes: values(0, 5, 10, 15),
				lunaCacheKeepaliveIntervalMinutes: values(2.5, 4.5),
				cacheKeepalive: flag,
				cacheKeepaliveIntervalMinutes: values(25, 55),
				proxyResponsesLite: flag,
				cacheDiagnostics: values("off", "status", "status-and-log"),
			}),
		},
		{ open: true },
	),
);

export function readConfigDocument(path: string): Record<string, unknown> {
	if (!existsSync(path)) return {};
	const document: unknown = JSON.parse(readFileSync(path, "utf-8"));
	if (!isObject(document)) throw new Error("Expected a JSON object");
	return document;
}

export function mergeConfigDocument(
	existing: Record<string, unknown>,
	patch: Record<string, unknown>,
): Record<string, unknown> {
	return {
		...existing,
		...Object.fromEntries(
			Object.entries(patch).map(([key, value]) => {
				const previous = Object.hasOwn(existing, key)
					? existing[key]
					: undefined;
				return [
					key,
					isObject(previous) && isObject(value)
						? mergeConfigDocument(previous, value)
						: value,
				];
			}),
		),
	};
}

export function writeConfigDocumentAtomic(
	path: string,
	document: Record<string, unknown>,
): void {
	if (
		document["settingsVersion"] !== undefined &&
		document["settingsVersion"] !== SETTINGS_VERSION
	)
		throw new Error(
			"This settings version is not supported. Upgrade Pi Codex Provider before saving it",
		);
	const current = { ...document, settingsVersion: SETTINGS_VERSION };
	if (!settingsDocument.check(current))
		throw new Error(
			"The settings contain invalid values. Check the file before saving it",
		);
	const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
	mkdirSync(dirname(path), { recursive: true });
	try {
		writeFileSync(temporary, `${JSON.stringify(current, null, 2)}\n`, {
			encoding: "utf-8",
			mode: 0o600,
		});
		renameSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
}
