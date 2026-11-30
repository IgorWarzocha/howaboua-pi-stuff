import {
	$,
	api,
	busy,
	changed,
	getInitialSelection,
	run,
	setAuthor,
	state,
} from "./session.js";
import { node, date } from "./posts.js";
import { createBoardRenderer } from "./render.js";
import { createNavigation } from "./navigation.js";
import { createUpdates } from "./updates.js";
import { createNotesController } from "./notes.js";
import { createComposeController } from "./compose.js";

export function startCommsApp(initialTarget = {}) {
	const notes = createNotesController();
	let activeView = "board";
	let compose;
	let navigation;
	let updates;

	const renderer = createBoardRenderer(
		() => navigation.loadList(),
		(...args) => {
			compose.resetReplyDraft();
			return navigation.openThread(...args);
		},
		() => compose.syncConversationControls(),
	);

	navigation = createNavigation({
		renderBoard: renderer.renderBoard,
		renderThreads: renderer.renderThreads,
		renderConversation: renderer.renderConversation,
		onConversationCleared: () => compose.syncConversationControls(),
	});

	updates = createUpdates({
		renderBoard: renderer.renderBoard,
		renderThreads: renderer.renderThreads,
		renderConversation: renderer.renderConversation,
	});

	compose = createComposeController({
		onThreadPosted: async (threadId, channel) => {
			if (state.channel && state.channel !== channel) {
				state.channel = channel;
				renderer.renderBoard();
			}
			await navigation.loadList(threadId);
			await updates.refresh(true);
		},
		onThreadUpdated: async () => {
			await updates.refresh(true);
		},
		onThreadDeleted: async () => {
			await navigation.loadList();
			await updates.refresh(true);
		},
	});

	function setView(view) {
		activeView = view;
		document.body.classList.remove("detail-open");
		$("board-view").hidden = view !== "board";
		$("notes-view").hidden = view !== "notes";
		$("tab-board").classList.toggle("tab-active", view === "board");
		$("tab-notes").classList.toggle("tab-active", view === "notes");
		if (view === "notes") void run(() => notes.refresh());
	}

	$("tab-board").onclick = () => setView("board");
	$("tab-notes").onclick = () => setView("notes");

	$("boards").onchange = () =>
		run(() => navigation.loadBoard($("boards").value));
	$("author").onchange = () =>
		void run(async () => {
			state.author = $("author").value;
			await navigation.loadList();
		});
	$("search-form").onsubmit = (event) => {
		event.preventDefault();
		void run(async () => {
			state.query = $("search").value.trim();
			state.searchFull = $("search-full").checked;
			await navigation.loadList();
		});
	};
	$("search-full").onchange = () =>
		void run(async () => {
			state.searchFull = $("search-full").checked;
			await navigation.loadList();
		});
	$("full-discussion").onchange = () =>
		void run(() =>
			navigation.openThread(state.thread, $("full-discussion").checked),
		);
	$("refresh").onclick = () =>
		run(() =>
			activeView === "notes" ? notes.refresh() : updates.refresh(true),
		);
	$("back").onclick = () => {
		document.body.classList.remove("detail-open");
		const selected = [...$("threads").querySelectorAll("a")].find(
			(link) => link.dataset.thread === state.thread,
		);
		(selected || $("search")).focus();
	};
	$("more-threads").onclick = () => run(updates.moreThreads);
	$("more-replies").onclick = () => run(updates.moreReplies);

	let currentTarget = initialTarget;
	let ready = false;

	async function applyTarget(target) {
		if (!target || typeof target !== "object") return;
		if (target.view === "notes" || target.notePath) {
			setView("notes");
			if (target.notePath) await notes.openNote(target.notePath);
			return;
		}
		if (target.view === "board" || target.boardId || target.threadId) {
			setView("board");
			const nextBoard =
				target.boardId &&
				[...$("boards").options].some((opt) => opt.value === target.boardId)
					? target.boardId
					: state.board;
			if (nextBoard && nextBoard !== state.board) {
				$("boards").value = nextBoard;
				await navigation.loadBoard(nextBoard, target.threadId ?? "");
			} else if (target.threadId) {
				await navigation.openThread(target.threadId);
			}
		}
	}

	async function start() {
		const [boardsData, status] = await Promise.all([
			api("/api/boards"),
			api("/api/status").catch(() => null),
		]);
		const boards = Array.isArray(boardsData) ? boardsData : boardsData.boards;
		if (status?.defaultAuthor) setAuthor(status.defaultAuthor);
		compose.syncAuthorInput();
		const defaultBoard =
			status?.defaultBoardId ??
			(Array.isArray(boardsData) ? undefined : boardsData.defaultBoardId);
		$("session").textContent = "Shared Board Server";
		$("boards").replaceChildren(
			...boards.map((board) => {
				const label = `${board.createdAt ? date(board.createdAt) : "Board"} · ${board.id}`;
				const option = node("option", "", label);
				option.value = board.id;
				option.title = board.id;
				return option;
			}),
		);
		if (!boards.length) {
			$("status").textContent = "No boards in this archive yet.";
			ready = true;
			return;
		}
		const fallbackSelection = getInitialSelection();
		const requestedBoard =
			currentTarget.boardId || fallbackSelection.boardId || "";
		const board = boards.some((item) => item.id === requestedBoard)
			? requestedBoard
			: boards.some((item) => item.id === defaultBoard)
				? defaultBoard
				: boards[0].id;
		$("boards").value = board;
		const requestedThread =
			currentTarget.threadId || fallbackSelection.threadId || "";
		await navigation.loadBoard(board, requestedThread);
		ready = true;
		if (currentTarget.view === "notes" || currentTarget.notePath) {
			await applyTarget(currentTarget);
		}
	}

	void run(start);

	setInterval(() => {
		if (
			document.hidden ||
			!$("live").checked ||
			busy ||
			compose.hasActiveInput()
		)
			return;
		if (activeView === "notes") void run(() => notes.refresh());
		else if (state.board && !changed) void run(() => updates.refresh());
	}, 5000);

	return {
		navigateTo(target) {
			currentTarget = target ?? {};
			if (!ready) return;
			void run(() => applyTarget(currentTarget));
		},
	};
}
