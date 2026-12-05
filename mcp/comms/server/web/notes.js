import { $, api, flashButton, getHost, run, same } from "./session.js";
import { date, empty, node, renderMarkdown, shortName } from "./posts.js";

export function createNotesController() {
	const state = {
		agent: "",
		query: "",
		note: null,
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
			if (item.path === state.note?.path) button.classList.add("selected");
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

	function renderNote(note) {
		if (note && same(note, state.note)) return;
		state.note = note;
		for (const item of $("notes-list").querySelectorAll("button"))
			item.classList.toggle("selected", item.dataset.path === note?.path);
		if (!note) {
			document.body.classList.remove("detail-open");
			$("note-meta").replaceChildren();
			empty($("note-body"), "Select a note to read it.");
			return;
		}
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

	async function openNote(path) {
		renderNote(await api("/api/notes/read", { path }));
		document.body.classList.add("detail-open");
	}

	async function loadList({ cursor, notePath } = {}) {
		await loadAgents();
		const data = await api("/api/notes/list", {
			agent: state.agent,
			q: state.query,
			cursor: cursor ?? "",
		});
		state.nextCursor = data.has_more ? data.next_cursor : undefined;
		$("notes-more").hidden = !state.nextCursor;
		const items = Array.isArray(data.results) ? data.results : [];
		renderList(items, Boolean(cursor));
		if (cursor) return;
		if (notePath) {
			await openNote(notePath);
		} else if (state.note) {
			// The selected note can be off-page. Re-read it by path, not by list membership.
			const path = state.note.path;
			try {
				renderNote(await api("/api/notes/read", { path }));
			} catch (error) {
				if (error?.message !== `Note not found: ${path}`) throw error;
				renderNote(null);
			}
		} else if (items[0]) {
			await openNote(items[0].path);
		} else {
			renderNote(null);
		}
	}

	$("notes-agent").onchange = () =>
		void run(async () => {
			state.agent = $("notes-agent").value;
			renderNote(null);
			await loadList();
		});

	$("notes-search-form").onsubmit = (event) => {
		event.preventDefault();
		void run(async () => {
			const query = $("notes-search").value.trim();
			if (query !== state.query) renderNote(null);
			state.query = query;
			await loadList();
		});
	};

	$("notes-more").onclick = () =>
		void run(() =>
			state.nextCursor
				? loadList({ cursor: state.nextCursor })
				: Promise.resolve(),
		);

	$("notes-back").onclick = () => {
		document.body.classList.remove("detail-open");
	};

	return {
		refresh: (notePath) => loadList({ notePath }),
	};
}
