import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import {
	PRUNING_OFF,
	pruningPolicy,
	type SessionPruningPolicy,
} from "./session-pruning-policy.js";
import { type Database, openDatabase } from "./sqlite.mjs";

export interface SessionRef {
	id: string;
	file: string | undefined;
}
export interface NoteRevision {
	id: string;
	path: string;
	text: string;
	mode: "replace" | "append" | "delete";
	createdAt: number;
	updatedAt: number;
}

/** One connection per extension process. Read-only access never creates a database or session. */
export class NotesStore {
	private db: Database | undefined;
	readonly path: string;
	constructor(path: string) {
		this.path = path;
	}
	private open(write = false): Database | undefined {
		if (this.db) return this.db;
		if (!write && !existsSync(this.path)) return undefined;
		if (write) mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
		const db = openDatabase(this.path);
		try {
			db.exec("PRAGMA busy_timeout = 5000");
			db.exec("PRAGMA journal_mode = WAL");
			db.exec("PRAGMA foreign_keys = ON");
			const version = db
				.prepare<[], { user_version: number }>("PRAGMA user_version")
				.get()?.user_version;
			if (version !== 0 && version !== 1) {
				throw new Error("Notes database version is not supported");
			}
			db.exec(`
			CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, file_path TEXT, updated_at INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS session_pruning (session_id TEXT PRIMARY KEY, windows INTEGER NOT NULL, days INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS notes (
				id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
				path TEXT NOT NULL, text TEXT NOT NULL, mode TEXT NOT NULL,
				created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
			);
			CREATE INDEX IF NOT EXISTS notes_session ON notes(session_id);
			PRAGMA user_version = 1;
		`);
			this.db = db;
			return db;
		} catch {
			db.close();
			throw new Error(
				"Local notes storage is unavailable. History remains available. Retry when local storage is restored.",
			);
		}
	}
	private record(db: Database, session: SessionRef): void {
		db.prepare(
			"INSERT INTO sessions VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET file_path = COALESCE(excluded.file_path, sessions.file_path), updated_at = excluded.updated_at",
		).run(session.id, session.file ?? null, Date.now());
	}
	pruningPolicy(sessionId: string): SessionPruningPolicy {
		const row = this.open()
			?.prepare(
				"SELECT windows, days FROM session_pruning WHERE session_id = ?",
			)
			.get(sessionId);
		return row ? pruningPolicy(row) : { ...PRUNING_OFF };
	}
	setPruningPolicy(sessionId: string, value: SessionPruningPolicy): void {
		const policy = pruningPolicy(value);
		this.open(true)!
			.prepare(
				"INSERT INTO session_pruning VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET windows = excluded.windows, days = excluded.days",
			)
			.run(sessionId, policy.windows, policy.days);
	}
	/** Persist only after a real mutation. Snapshot revisions remain immutable for branch navigation. */
	write(session: SessionRef, note: Omit<NoteRevision, "id">): NoteRevision {
		const db = this.open(true)!;
		const revision = { ...note, id: randomUUID() };
		db.transaction(() => {
			this.record(db, session);
			db.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?)").run(
				revision.id,
				session.id,
				revision.path,
				revision.text,
				revision.mode,
				revision.createdAt,
				revision.updatedAt,
			);
		})();
		return revision;
	}
	read(id: string): NoteRevision | undefined {
		const row = this.open()
			?.prepare<[string], NoteRevision>(
				"SELECT id, path, text, mode, created_at AS createdAt, updated_at AS updatedAt FROM notes WHERE id = ?",
			)
			.get(id);
		return row ?? undefined;
	}
	updateFile(session: SessionRef): void {
		if (!session.file) return;
		this.open()
			?.prepare("UPDATE sessions SET file_path = ? WHERE id = ?")
			.run(session.file, session.id);
	}
	/** Exact native thread lookup only. The JSONL header and binding remain authoritative. */
	sessionFile(threadId: string): string | undefined {
		return (
			this.open()
				?.prepare<[string], { file_path: string | null }>(
					"SELECT file_path FROM sessions WHERE id = ?",
				)
				.get(threadId)?.file_path ?? undefined
		);
	}
	status(): { sessions: number; revisions: number } {
		const db = this.open();
		const count = (table: string) =>
			(
				db?.prepare(`SELECT count(*) AS n FROM ${table}`).get() as
					| { n: number }
					| undefined
			)?.n ?? 0;
		return {
			sessions: count("sessions"),
			revisions: count("notes"),
		};
	}
	sessionFiles(): Record<string, string | null> {
		const rows =
			this.open()
				?.prepare<[], { id: string; file_path: string | null }>(
					"SELECT id, file_path FROM sessions",
				)
				.all() ?? [];
		return Object.fromEntries(rows.map((row) => [row.id, row.file_path]));
	}
	prune(activeSessionId: string): {
		removed: number;
		unknownPaths: number;
		inaccessible: number;
	} {
		const db = this.open();
		const result = { removed: 0, unknownPaths: 0, inaccessible: 0 };
		if (!db) return result;
		const sessions = db.prepare("SELECT id, file_path FROM sessions").all() as {
			id: string;
			file_path: string | null;
		}[];
		for (const session of sessions) {
			if (session.id === activeSessionId) continue;
			if (!session.file_path) {
				result.unknownPaths++;
				continue;
			}
			try {
				statSync(session.file_path);
			} catch (error) {
				// Only missing paths prove deletion. Permission failures and malformed paths do not.
				if ((error as NodeJS.ErrnoException).code === "ENOENT") {
					db.prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
					result.removed++;
				} else result.inaccessible++;
			}
		}
		return result;
	}
	close(): void {
		this.db?.close();
		this.db = undefined;
	}
}
