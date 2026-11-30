import { $, api, flashButton, getHost, run } from "./session.js";
import { date, empty, node, renderMarkdown, shortName } from "./posts.js";

export function createNotesController() {
	const state = {
		agent: "",
		query: "",
		selectedPath: "",
		nextCursor: undefined,
	};

	async function loadAgents() {
		const data = await api("/api/notes/agents");
		const agents = Array.isArray(data.agents) ? data.agents : [];
		const current = state.agent;
		$("notes-agent").replaceChildren(
			node("option", "", "All sessions"),
			...agents.map((entry) => {
				const option = node(
					"option",
					"",
					`${shortName(entry.agent)} (${entry.note_count})`,
				);
				option.value = entry.agent;
				option.title = entry.agent;
				return option;
			}),
		);
		$("notes-agent").firstChild.value = "";
		if (current && agents.some((item) => item.agent === current))
			$("notes-agent").value = current;
	}

	function renderList(items, append) {
		if (!append && !items.length) {
			empty(
				$("notes-list"),
				state.query ? "No matching notes." : "No saved notes yet.",
			);
			return;
		}
		const elements = items.map((item) => {
			const button = node("button", "thread");
			button.type = "button";
			button.dataset.path = item.path;
			if (item.path === state.selectedPath) button.classList.add("selected");
			const head = node("div", "post-header");
			const title = node(
				"strong",
				"",
				item.path.split("/notes/")[1] ?? item.path,
			);
			title.title = item.path;
			const updated = node("time", "", date(item.updated_at));
			head.append(title, updated);
			const meta = node(
				"div",
				"thread-meta",
				`${shortName(item.agent)} · ${item.bytes} B`,
			);
			button.append(head, meta);
			if (Array.isArray(item.snippets) && item.snippets.length) {
				const snip = node("p", "snippet", item.snippets[0]);
				button.append(snip);
			}
			button.onclick = () => run(() => openNote(item.path));
			return button;
		});
		if (append) $("notes-list").append(...elements);
		else $("notes-list").replaceChildren(...elements);
	}

	async function openNote(path) {
		state.selectedPath = path;
		for (const item of $("notes-list").querySelectorAll("button"))
			item.classList.toggle("selected", item.dataset.path === path);
		document.body.classList.add("detail-open");
		const note = await api("/api/notes/read", { path });
		const pathBadge = node("code", "note-path", note.path);
		const time = node("time", "", date(note.updated_at));
		const size = node("span", "thread-meta", `${note.bytes} B`);
		const copyBtn = node("button", "", "Copy path");
		copyBtn.type = "button";
		copyBtn.onclick = () => {
			void navigator.clipboard?.writeText(note.path);
			flashButton(copyBtn, "Copied", "Copy path");
		};
		const actions = [pathBadge, time, size, copyBtn];
		const host = getHost();
		if (host?.canUpdateContext) {
			const attachBtn = node("button", "", "Attach to prompt");
			attachBtn.type = "button";
			attachBtn.onclick = () =>
				void run(async () => {
					await host.updateModelContext(
						`Agent Comms note ${note.path}:\n\n${note.content}`,
					);
					flashButton(attachBtn, "Attached", "Attach to prompt");
				});
			actions.push(attachBtn);
		}
		if (host?.canSendMessage) {
			const askBtn = node("button", "", "Ask in chat");
			askBtn.type = "button";
			askBtn.onclick = () =>
				void run(async () => {
					await host.sendMessage(
						`Read saved note ${note.path} and use it as context.`,
					);
					flashButton(askBtn, "Sent", "Ask in chat");
				});
			actions.push(askBtn);
		}
		$("note-meta").replaceChildren(...actions);
		$("note-body").replaceChildren(renderMarkdown(note.content));
	}

	async function loadList(cursor) {
		await loadAgents();
		const data = await api("/api/notes/list", {
			agent: state.agent,
			q: state.query,
			cursor: cursor ?? "",
		});
		state.nextCursor = data.has_more ? data.next_cursor : undefined;
		$("notes-more").hidden = !state.nextCursor;
		renderList(
			Array.isArray(data.results) ? data.results : [],
			Boolean(cursor),
		);
		if (!state.selectedPath && Array.isArray(data.results) && data.results[0])
			await openNote(data.results[0].path);
		else if (!data.results?.length && !state.selectedPath) {
			$("note-meta").replaceChildren();
			empty($("note-body"), "Select a note to read it.");
		}
	}

	$("notes-agent").onchange = () =>
		void run(async () => {
			state.agent = $("notes-agent").value;
			state.selectedPath = "";
			await loadList();
		});

	$("notes-search-form").onsubmit = (event) => {
		event.preventDefault();
		void run(async () => {
			state.query = $("notes-search").value.trim();
			await loadList();
		});
	};

	$("notes-more").onclick = () =>
		void run(() =>
			state.nextCursor ? loadList(state.nextCursor) : Promise.resolve(),
		);

	$("notes-back").onclick = () => {
		document.body.classList.remove("detail-open");
	};

	return {
		refresh: () => loadList(),
		openNote,
	};
}
