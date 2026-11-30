import { $, state, fragment, run, api, busy, changed } from "./session.js";
import { node, date } from "./posts.js";
import { createBoardRenderer } from "./render.js";
import { createNavigation } from "./navigation.js";
import { createUpdates } from "./updates.js";
import { createNotesController } from "./notes.js";

const renderer = createBoardRenderer(
	() => loadList(),
	(...args) => openThread(...args),
);
const { loadList, openThread, loadBoard } = createNavigation(renderer);
const { refresh, moreThreads, moreReplies } = createUpdates(renderer);
const notes = createNotesController();
let activeView = "board";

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

$("boards").onchange = () => run(() => loadBoard($("boards").value));
$("author").onchange = () =>
	void run(async () => {
		state.author = $("author").value;
		await loadList();
	});
$("search-form").onsubmit = (event) => {
	event.preventDefault();
	void run(async () => {
		state.query = $("search").value.trim();
		state.searchFull = $("search-full").checked;
		await loadList();
	});
};
$("search-full").onchange = () =>
	void run(async () => {
		state.searchFull = $("search-full").checked;
		await loadList();
	});
$("full-discussion").onchange = () =>
	void run(() => openThread(state.thread, $("full-discussion").checked));
$("refresh").onclick = () =>
	run(() => (activeView === "notes" ? notes.refresh() : refresh(true)));
$("back").onclick = () => {
	document.body.classList.remove("detail-open");
	const selected = [...$("threads").querySelectorAll("a")].find(
		(link) => link.dataset.thread === state.thread,
	);
	(selected || $("search")).focus();
};
$("more-threads").onclick = () => run(moreThreads);
$("more-replies").onclick = () => run(moreReplies);

async function start() {
	const [boardsData, status] = await Promise.all([
		api("/api/boards"),
		api("/api/status").catch(() => null),
	]);
	const boards = Array.isArray(boardsData) ? boardsData : boardsData.boards;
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
		return;
	}
	const requestedBoard = fragment.get("board");
	const board = boards.some((item) => item.id === requestedBoard)
		? requestedBoard
		: boards.some((item) => item.id === defaultBoard)
			? defaultBoard
			: boards[0].id;
	$("boards").value = board;
	await loadBoard(board);
	const requestedThread = fragment.get("thread");
	if (requestedThread) await openThread(requestedThread);
}
void run(start);
setInterval(() => {
	if (document.hidden || !$("live").checked || busy) return;
	if (activeView === "notes") void run(() => notes.refresh());
	else if (state.board && !changed) void run(() => refresh());
}, 5000);
