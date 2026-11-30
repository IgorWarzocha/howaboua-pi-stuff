import type { AgentToolResult } from "@earendil-works/pi-coding-agent";
import {
	arr,
	bool,
	compile,
	int,
	obj,
	opt,
	str,
	unsafe,
} from "@earendil-works/pi-schema";

const OPTIONAL_STRING = opt(str());
const OPTIONAL_BOOLEAN = opt(bool());
const OPTIONAL_INT = opt(int({ minimum: 0 }));

// Pi codemode needs this declaration to return structuredContent rather than text.
export const NOTES_OUTPUT_SCHEMA = {
	...obj({}, { open: true }),
	additionalProperties: true,
};

const NOTE_SUMMARY = obj(
	{
		path: str(),
		agent: OPTIONAL_STRING,
		updated_at: OPTIONAL_STRING,
		bytes: OPTIONAL_INT,
		match_count: OPTIONAL_INT,
		snippets: opt(arr(str())),
	},
	{ open: true },
);

const NOTES_RESULT_SCHEMA = obj(
	{
		results: opt(arr(NOTE_SUMMARY)),
		path: OPTIONAL_STRING,
		agent: OPTIONAL_STRING,
		updated_at: OPTIONAL_STRING,
		content: OPTIONAL_STRING,
		bytes: OPTIONAL_INT,
		created: OPTIONAL_BOOLEAN,
		deleted: OPTIONAL_BOOLEAN,
		has_more: OPTIONAL_BOOLEAN,
		next_cursor: OPTIONAL_STRING,
		warnings: opt(arr(str())),
		warning: OPTIONAL_STRING,
		read_only: OPTIONAL_BOOLEAN,
		saved_at: OPTIONAL_STRING,
		captured_at: OPTIONAL_STRING,
		actions: opt(
			unsafe<Record<string, string>>({
				type: "object",
				patternProperties: { "^.*$": str() },
			}),
		),
		rules: opt(
			unsafe<Record<string, string>>({
				type: "object",
				patternProperties: { "^.*$": str() },
			}),
		),
	},
	{ open: false },
);

const notesResultSchemaValidator = compile(NOTES_RESULT_SCHEMA);

/** One canonical payload for native text and every programmatic caller. */
export function noteResult(
	payload: unknown,
	additionalWarning?: string,
): AgentToolResult<unknown> {
	if (!notesResultSchemaValidator.check(payload))
		throw new Error("Invalid Notes result. Reread before retrying a write.");
	// Keep access warnings, but omit redundant storage bookkeeping.
	const {
		read_only: _readOnly,
		warning,
		saved_at: _savedAt,
		captured_at: _capturedAt,
		...visible
	} = payload;
	if (warning !== undefined || additionalWarning !== undefined)
		visible.warnings = [
			...(visible.warnings ?? []),
			...(warning === undefined ? [] : [warning]),
			...(additionalWarning === undefined ? [] : [additionalWarning]),
		];
	return {
		content: [{ type: "text", text: JSON.stringify(visible) }],
		structuredContent: visible,
		details: {},
	};
}
