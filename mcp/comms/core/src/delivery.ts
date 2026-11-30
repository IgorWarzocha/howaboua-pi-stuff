import { resolve } from "node:path";
import { BOARD_ID_PATTERN } from "./client-config.ts";
import {
	boardSessionRef,
	parseSessionDeliveryRequest,
} from "./session-inbox.ts";
import { BoardStore } from "./store.ts";

/** Host lifecycle boundary. Selected archive and board must already exist. */
export function boardSessionDelivery(
	archivePath: string,
	board: string,
	input: unknown,
) {
	if (!BOARD_ID_PATTERN.test(board)) throw new Error("Invalid Board ID");
	const archive = resolve(archivePath);
	const { host, session_id, claim, ack, announcement, deregister } =
		parseSessionDeliveryRequest(input);
	const ref = boardSessionRef(board, host, session_id);
	if (deregister) {
		const writer = new BoardStore(archive, true, [], board);
		try {
			return writer.deregisterSession(board, ref);
		} finally {
			writer.close();
		}
	}
	if (claim) {
		const writer = new BoardStore(archive, true, [], board);
		try {
			return writer.claimSessionDelivery(board, ref, host);
		} finally {
			writer.close();
		}
	}
	if (ack === undefined) {
		const reader = new BoardStore(archive, false);
		try {
			const known = reader.readSessionDelivery(board, ref);
			if (known) return known;
		} finally {
			reader.close();
		}
	}
	const writer = new BoardStore(archive, true, [], board);
	try {
		return ack === undefined
			? writer.enrollSession(board, ref, host)
			: writer.acknowledgeSession(board, ref, ack, announcement === true);
	} finally {
		writer.close();
	}
}
