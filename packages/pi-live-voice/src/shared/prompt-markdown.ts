import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Write a template file atomically (wx, 0600) only if missing; returns true if created. */
export function seedPromptTemplate(
	promptPath: string,
	template: string,
): boolean {
	mkdirSync(dirname(promptPath), { recursive: true });
	try {
		writeFileSync(promptPath, template, {
			encoding: "utf8",
			flag: "wx",
			mode: 0o600,
		});
		return true;
	} catch (error) {
		if (hasFsCode(error, "EEXIST")) return false;
		throw error;
	}
}

export function readMarkdownPrompt(
	promptPath: string,
	label: string,
	optional = false,
): string | undefined {
	let source: string;
	try {
		source = readFileSync(promptPath, "utf8");
	} catch (error) {
		if (optional && hasFsCode(error, "ENOENT")) return undefined;
		throw new Error(
			`Could not read ${label} at ${promptPath}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
	try {
		return stripMarkdownComments(source, label);
	} catch (error) {
		throw new Error(
			`Invalid ${label} at ${promptPath}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

function stripMarkdownComments(source: string, label = "Voice prompt"): string {
	let output = "";
	let cursor = 0;
	while (cursor < source.length) {
		const opening = source.indexOf("<!--", cursor);
		const strayClosing = source.indexOf("-->", cursor);
		if (strayClosing !== -1 && (opening === -1 || strayClosing < opening)) {
			throw new Error(`${label} contains an unmatched Markdown comment close`);
		}
		if (opening === -1) {
			output += source.slice(cursor);
			break;
		}
		output += source.slice(cursor, opening);
		const closing = source.indexOf("-->", opening + 4);
		if (closing === -1) {
			throw new Error(`${label} contains an unclosed Markdown comment`);
		}
		cursor = closing + 3;
	}
	return output
		.replace(/\n[ \t]+\n/g, "\n\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function hasFsCode(error: unknown, code: string): boolean {
	return error instanceof Error && "code" in error && error.code === code;
}
