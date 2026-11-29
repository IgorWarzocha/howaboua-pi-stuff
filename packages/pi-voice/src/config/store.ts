import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { VoiceConfig } from "../types.ts";
import { createDefaultVoiceConfig, VOICE_CONFIG_BASENAME } from "./defaults.ts";
import { normalizeVoiceConfig } from "./schema.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeDocument(
	existing: Record<string, unknown>,
	owned: Record<string, unknown>,
): Record<string, unknown> {
	const merged = { ...existing };
	for (const [key, value] of Object.entries(owned)) {
		const previous = merged[key];
		merged[key] =
			isRecord(previous) && isRecord(value)
				? mergeDocument(previous, value)
				: value;
	}
	return merged;
}

function clearAbsentOwnedOptionals(
	document: Record<string, unknown>,
	owned: Record<string, unknown>,
): void {
	const openai = isRecord(document["openai"]) ? document["openai"] : undefined;
	const ownedOpenai = isRecord(owned["openai"]) ? owned["openai"] : undefined;
	if (!openai || !ownedOpenai) return;
	for (const key of [
		"contextModel",
		"inputDevice",
		"outputDevice",
		"customRustBinariesDir",
	]) {
		if (!(key in ownedOpenai)) delete openai[key];
	}
	const lan = isRecord(openai["lan"]) ? openai["lan"] : undefined;
	const ownedLan = isRecord(ownedOpenai["lan"])
		? ownedOpenai["lan"]
		: undefined;
	if (lan && ownedLan) {
		for (const key of ["customWebAppPath", "port"]) {
			if (!(key in ownedLan)) delete lan[key];
		}
	}
}

export function getVoiceConfigPath(agentDir: string): string {
	return join(agentDir, VOICE_CONFIG_BASENAME);
}

export function readVoiceConfig(
	configPath: string,
	strict = false,
): VoiceConfig {
	if (!existsSync(configPath)) return createDefaultVoiceConfig();
	try {
		const parsed = JSON.parse(readFileSync(configPath, "utf8")) as unknown;
		return normalizeVoiceConfig(parsed, strict);
	} catch (error) {
		if (strict) {
			throw new Error(
				`Cannot read global voice settings at ${configPath}. Correct the JSON or file permissions, then reload settings.`,
				{ cause: error },
			);
		}
		console.warn(
			`[pi-voice] Failed to read ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
		);
		return createDefaultVoiceConfig();
	}
}

export function writeVoiceConfig(
	config: VoiceConfig,
	configPath: string,
): { ok: true } | { ok: false; error: string } {
	const temporaryPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
	try {
		mkdirSync(dirname(configPath), { recursive: true });
		const normalized = normalizeVoiceConfig(config, false) as unknown as Record<
			string,
			unknown
		>;
		let document = normalized;
		if (existsSync(configPath)) {
			try {
				const existing = JSON.parse(
					readFileSync(configPath, "utf8"),
				) as unknown;
				if (isRecord(existing)) document = mergeDocument(existing, normalized);
			} catch {
				// An explicit write replaces an unreadable document.
			}
		}
		clearAbsentOwnedOptionals(document, normalized);
		writeFileSync(temporaryPath, `${JSON.stringify(document, null, 2)}\n`, {
			encoding: "utf8",
			mode: 0o600,
		});
		renameSync(temporaryPath, configPath);
		return { ok: true };
	} catch (error) {
		try {
			rmSync(temporaryPath, { force: true });
		} catch {
			// Preserve the original write error.
		}
		return {
			ok: false,
			error: error instanceof Error ? error.message : String(error),
		};
	}
}
