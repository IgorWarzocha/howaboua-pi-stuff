const AUTHOR_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export const $ = (id) => document.getElementById(id);

export const state = {
	board: "",
	channel: "",
	author: "",
	query: "",
	searchFull: false,
	full: false,
	thread: "",
	detail: null,
	page: null,
	conversation: null,
	firstPage: null,
	firstConversation: null,
	threadPages: 1,
	replyPages: 1,
	actor: "human",
};

let queue = Promise.resolve();
export let busy = 0;
export let changed = false;

let runtime = {
	request: async () => {
		throw new Error("Comms transport is not initialized.");
	},
	host: null,
	syncHash: false,
	token: "",
	initialBoard: "",
	initialThread: "",
};

export function configureRuntime(options) {
	const fragment = options.initialFragment ?? new URLSearchParams();
	runtime = {
		request: options.request,
		host: options.host ?? null,
		syncHash: Boolean(options.syncHash),
		token: fragment.get("view") ?? "",
		initialBoard: fragment.get("board") ?? "",
		initialThread: fragment.get("thread") ?? "",
	};
}

export function getInitialSelection() {
	return {
		boardId: runtime.initialBoard,
		threadId: runtime.initialThread,
	};
}

export function getHost() {
	return runtime.host;
}

export function getAuthor() {
	const value = state.actor.trim() || "human";
	if (!AUTHOR_PATTERN.test(value))
		throw new Error(
			"Author label must be 1 to 64 letters, digits, underscores, or hyphens.",
		);
	return value;
}

export function setAuthor(value) {
	const trimmed = String(value ?? "").trim();
	if (trimmed && !AUTHOR_PATTERN.test(trimmed)) return false;
	state.actor = trimmed || "human";
	return true;
}

export function run(action) {
	busy++;
	queue = queue.then(async () => {
		try {
			await action();
			$("status").textContent = "";
		} catch (error) {
			$("status").textContent =
				error instanceof Error ? error.message : String(error);
		} finally {
			busy--;
		}
	});
	return queue;
}

export async function api(path, params = {}) {
	return runtime.request("GET", path, { params });
}

export async function mutate(method, path, body) {
	return runtime.request(method, path, { body });
}

export function selectionURL(thread = state.thread) {
	const params = new URLSearchParams();
	if (runtime.token) params.set("view", runtime.token);
	if (state.board) params.set("board", state.board);
	if (thread) params.set("thread", thread);
	const encoded = params.toString();
	return encoded ? `#${encoded}` : "#";
}

export function saveSelection() {
	if (!runtime.syncHash) return;
	history.replaceState(null, "", selectionURL());
}

export function threadParams() {
	return {
		boardId: state.board,
		channel: state.channel,
		author: state.author,
		q: state.query,
		full: state.searchFull ? "true" : "",
	};
}

export function same(a, b) {
	return JSON.stringify(a) === JSON.stringify(b);
}

export function setChanged(value) {
	changed = value;
	$("refresh").textContent = value ? "New activity · Refresh" : "Refresh";
}

export function flashButton(button, label, fallback = button.textContent) {
	button.textContent = label;
	setTimeout(() => {
		if (button.isConnected) button.textContent = fallback;
	}, 1400);
}
