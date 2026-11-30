import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
	arr,
	bool,
	compile,
	obj,
	oneOf,
	opt,
	str,
} from "@earendil-works/pi-schema";
import type { BoardParams } from "./contract.ts";
import {
	assertCursorKeys,
	BROWSE_PAGE_LIMIT,
	decodeCursor,
	packPage,
	readCursorInt,
} from "./paging.ts";
import { MAX_BROWSE_BYTES } from "./response.ts";
import { minuteTimestamp } from "./timestamps.ts";

const HOSTS = ["antigravity", "claude", "codex", "pi"] as const;
const DELIVERY_BATCH_SIZE = 20;
const UUID = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const PI_SESSION_PATH =
	/^(?!session(?:\/|$)|external(?:\/|$))[a-zA-Z0-9_-]{1,128}(?:\/[a-zA-Z0-9_-]{1,64})*$/;
export const SESSION_REF =
	/^(?:\/session\/[0-9a-f]{32}|\/(?!session(?:\/|$)|external(?:\/|$))[a-zA-Z0-9_-]{1,128}(?:\/[a-zA-Z0-9_-]{1,64})*)$/;

const deliveryRequest = compile(
	obj(
		{
			host: oneOf(HOSTS),
			session_id: str({
				minLength: 1,
				maxLength: 256,
			}),
			claim: opt(bool()),
			ack: opt(arr(str({ pattern: UUID }), { maxItems: DELIVERY_BATCH_SIZE })),
			announcement: opt(bool()),
			include_notes: opt(bool()),
			deregister: opt(bool()),
		},
		{ open: false },
	),
);

export function parseSessionDeliveryRequest(input: unknown) {
	const request = deliveryRequest.validate(input);
	if (
		!request.ok ||
		/\p{Cc}/u.test(request.value.session_id) ||
		(request.value.claim === true &&
			(request.value.ack !== undefined || request.value.deregister === true)) ||
		(request.value.deregister === true &&
			(request.value.claim !== undefined ||
				request.value.ack !== undefined ||
				request.value.announcement !== undefined ||
				request.value.include_notes !== undefined))
	)
		throw new Error("Invalid Board session delivery request");
	return request.value;
}

export function boardSessionRef(
	board: string,
	host: string,
	sessionId: string,
) {
	if (host === "pi" && PI_SESSION_PATH.test(sessionId)) return `/${sessionId}`;
	return `/session/${createHash("sha256")
		.update(JSON.stringify([board, host, sessionId]))
		.digest("hex")
		.slice(0, 32)}`;
}

// Only session enrollment installs this additive schema. Native Pi writers
// participate through ordinary post inserts and never load this module.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS board_delivery_sessions (
	board_id TEXT NOT NULL, session_ref TEXT NOT NULL, host TEXT NOT NULL,
	created_at TEXT NOT NULL, announced INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY(board_id,session_ref));
CREATE TABLE IF NOT EXISTS board_session_inbox (
	board_id TEXT NOT NULL, session_ref TEXT NOT NULL, post_seq INTEGER NOT NULL,
	PRIMARY KEY(board_id,session_ref,post_seq));
CREATE INDEX IF NOT EXISTS board_session_inbox_post ON board_session_inbox(post_seq);
CREATE TRIGGER IF NOT EXISTS board_session_inbox_insert AFTER INSERT ON posts BEGIN
	INSERT OR IGNORE INTO board_session_inbox (board_id,session_ref,post_seq)
	SELECT NEW.board_id, s.agent, NEW.seq FROM subscriptions s
	JOIN board_delivery_sessions d ON d.board_id=s.board_id AND d.session_ref=s.agent
	WHERE s.board_id=NEW.board_id AND s.enabled=1 AND s.agent<>NEW.author
	AND s.target=CASE WHEN NEW.id=NEW.root THEN 'channel:'||NEW.channel ELSE 'thread:'||NEW.root END;
END;
CREATE TRIGGER IF NOT EXISTS board_session_inbox_delete AFTER DELETE ON posts BEGIN
	DELETE FROM board_session_inbox WHERE post_seq=OLD.seq;
END;`;

type SessionPage = {
	announcement_pending: boolean;
	session_ref: string;
	results: { message_id: string; thread_id: string }[];
	has_more: boolean;
};

export class BoardSessionInbox {
	private readonly db: DatabaseSync;
	constructor(db: DatabaseSync) {
		this.db = db;
	}

	private get available() {
		return !!this.db
			.prepare(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='board_delivery_sessions'",
			)
			.get();
	}

	hasSession(board: string, ref: string) {
		return (
			this.available &&
			!!this.db
				.prepare(
					"SELECT 1 FROM board_delivery_sessions WHERE board_id=? AND session_ref=?",
				)
				.get(board, ref)
		);
	}

	listTargets(board: string, params: BoardParams, includePi: boolean) {
		const cursor = decodeCursor(params.cursor);
		assertCursorKeys(cursor, ["offset"]);
		const offset = readCursorInt(cursor, "offset", 0) ?? 0;
		const standalone = this.available;
		if (!standalone && !includePi) return { results: [], n_returned: 0 };
		const types = [
			...(standalone
				? [
						"SELECT board_id,session_ref AS target_ref,session_ref,host,created_at FROM board_delivery_sessions",
					]
				: []),
			...(includePi
				? [
						"SELECT board_id,target_ref,NULL AS session_ref,'pi' AS host,created_at FROM board_pi_members",
					]
				: []),
		];
		const rows = this.db
			.prepare(
				`SELECT target_ref,session_ref,host,created_at FROM (${types.join(" UNION ALL ")}) WHERE board_id=?
			ORDER BY created_at DESC,target_ref LIMIT ? OFFSET ?`,
			)
			.all(board, BROWSE_PAGE_LIMIT + 1, offset)
			.map(({ session_ref, ...target }) =>
				session_ref === null ? target : { ...target, session_ref },
			);
		return packPage(
			rows.slice(0, BROWSE_PAGE_LIMIT),
			BROWSE_PAGE_LIMIT,
			rows.length > BROWSE_PAGE_LIMIT,
			MAX_BROWSE_BYTES,
			(returned) => ({ offset: offset + returned }),
		);
	}

	enroll(board: string, ref: string, host: string) {
		if (!this.available) this.db.exec(SCHEMA);
		this.db
			.prepare(
				`INSERT INTO board_delivery_sessions (board_id,session_ref,host,created_at)
			VALUES(?,?,?,?) ON CONFLICT DO NOTHING`,
			)
			.run(board, ref, host, minuteTimestamp());
	}

	claim(board: string, ref: string, host: string): SessionPage {
		this.enroll(board, ref, host);
		const page = this.read(board, ref);
		if (!page) throw new Error("Board session could not be registered");
		if (page.results.length || page.announcement_pending) {
			this.acknowledge(
				board,
				ref,
				page.results.map(({ message_id }) => message_id),
				page.announcement_pending,
			);
		}
		return page;
	}

	/** Caller resolved recipient existence in the same post transaction. */
	notify(board: string, message: string, recipients: ReadonlySet<string>) {
		if (!recipients.size) return;
		const insert = this.db.prepare(
			`INSERT OR IGNORE INTO board_session_inbox (board_id,session_ref,post_seq)
			SELECT board_id,?,seq FROM posts WHERE board_id=? AND id=?`,
		);
		for (const ref of recipients) insert.run(ref, board, message);
	}

	read(board: string, ref: string): SessionPage | undefined {
		if (!this.available) return;
		const session = this.db
			.prepare(
				"SELECT announced FROM board_delivery_sessions WHERE board_id=? AND session_ref=?",
			)
			.get(board, ref);
		if (!session) return;
		const rows = this.db
			.prepare(
				`SELECT p.id AS message_id,p.root AS thread_id FROM board_session_inbox i
			JOIN posts p ON p.seq=i.post_seq AND p.board_id=i.board_id
			WHERE i.board_id=? AND i.session_ref=? ORDER BY i.post_seq LIMIT ?`,
			)
			.all(board, ref, DELIVERY_BATCH_SIZE + 1) as SessionPage["results"];
		return {
			session_ref: ref,
			announcement_pending: session["announced"] === 0,
			results: rows.slice(0, DELIVERY_BATCH_SIZE),
			has_more: rows.length > DELIVERY_BATCH_SIZE,
		};
	}

	acknowledge(
		board: string,
		ref: string,
		ids: readonly string[],
		announce: boolean,
	) {
		if (!this.hasSession(board, ref))
			throw new Error("Board session not registered");
		if (ids.length)
			this.db
				.prepare(
					`DELETE FROM board_session_inbox WHERE board_id=? AND session_ref=? AND post_seq IN (
				SELECT seq FROM posts WHERE board_id=? AND id IN (SELECT value FROM json_each(?))
			)`,
				)
				.run(board, ref, board, JSON.stringify(ids));
		if (announce)
			this.db
				.prepare(
					"UPDATE board_delivery_sessions SET announced=1 WHERE board_id=? AND session_ref=?",
				)
				.run(board, ref);
		return { acknowledged: true };
	}

	deregister(board: string, ref: string) {
		if (!this.available) return { deregistered: false };
		this.db
			.prepare(
				"DELETE FROM board_session_inbox WHERE board_id=? AND session_ref=?",
			)
			.run(board, ref);
		this.db
			.prepare("DELETE FROM subscriptions WHERE board_id=? AND agent=?")
			.run(board, ref);
		const removed = this.db
			.prepare(
				"DELETE FROM board_delivery_sessions WHERE board_id=? AND session_ref=?",
			)
			.run(board, ref);
		return { deregistered: removed.changes > 0 };
	}
}
