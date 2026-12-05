import {
	arr,
	compile,
	lit,
	num,
	obj,
	opt,
	str,
	union,
} from "@earendil-works/pi-schema";
import { contextTargetAgent, isContextAgentName } from "./agent-identity.js";
import { normalizeNoteParams, readNotes } from "./notes.js";
import type { NoteRevision } from "./store.js";

const Snapshot = obj(
	{
		protocol: lit(1),
		timestamp: num({ minimum: 0 }),
		files: arr(
			obj(
				{
					path: str(),
					text: str(),
					createdAt: num(),
					updatedAt: num(),
					operation: opt(
						union([lit("local_append_overlay"), lit("local_replacement")]),
					),
				},
				{ open: true },
			),
		),
	},
	{ open: true },
);

const snapshotValidator = compile(Snapshot);

/** Retained checkpoints remain readable without a running owner or database. */
export function readAttachmentSnapshot(
	snapshot: unknown,
	params: Record<string, unknown>,
): Record<string, unknown> {
	if (!snapshotValidator.check(snapshot))
		throw new Error("Invalid retained note snapshot");
	const action = String(params["action"]);
	if (
		![
			"list",
			"read",
			"search",
			"list_files_by_prefix",
			"read_file",
			"search_contents",
		].includes(action)
	)
		throw new Error(
			"Retained checkpoints are read-only; resume the attached owner to write notes",
		);
	const path =
		params["agent"] ??
		params["path"] ??
		params["prefix"] ??
		params["path_prefix"];
	const owner = snapshot.files[0]
		? contextTargetAgent("notes", { path: snapshot.files[0].path }, "/root")
		: "/root";
	const agent =
		typeof path === "string" && path.startsWith("/")
			? path.includes("/notes")
				? contextTargetAgent("notes", { path }, "/root")
				: path
			: owner;
	const notes = new Map<string, NoteRevision>();
	for (const file of snapshot.files) {
		if (
			!isContextAgentName(
				contextTargetAgent("notes", { path: file.path }, agent),
			) ||
			!file.path.includes("/notes/")
		)
			throw new Error("Invalid retained note path");
		if (!file.path.startsWith(`${agent}/notes/`)) continue;
		const local = file.path.slice(`${agent}/notes/`.length);
		notes.set(local, {
			...file,
			path: local,
			id: file.path,
			mode: file.operation === "local_append_overlay" ? "append" : "replace",
		});
	}
	return readNotes(notes, normalizeNoteParams(params, agent), agent);
}
