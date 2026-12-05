import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function resolveCommsArchivePaths(
	board: string,
	notes?: string,
): { archivePath: string; notesPath: string } {
	if (!board) throw new Error("An explicit Comms archive path is required");
	const archivePath = resolve(board);
	const notesPath = notes
		? resolve(notes)
		: join(dirname(archivePath), "notes.sqlite");
	if (archivePath === notesPath || sameExistingFile(archivePath, notesPath))
		throw new Error(
			"Board and Notes require separate SQLite files. Choose a different Notes path (--notes).",
		);
	return { archivePath, notesPath };
}

function sameExistingFile(board: string, notes: string): boolean {
	const boardFile = statSync(board, { bigint: true, throwIfNoEntry: false });
	if (!boardFile) return false;
	const notesFile = statSync(notes, { bigint: true, throwIfNoEntry: false });
	return (
		notesFile !== undefined &&
		boardFile.dev === notesFile.dev &&
		boardFile.ino === notesFile.ino
	);
}
