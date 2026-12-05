import {
	$,
	api,
	flashButton,
	getAuthor,
	getHost,
	mutate,
	run,
	setAuthor,
	state,
} from "./session.js";
import { node } from "./posts.js";

const REASONING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"];

function parseNotify(raw) {
	return raw
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
}

function statusChoices(conversation) {
	if (!conversation) return [];
	if (conversation.queue) {
		return conversation.queue.state === "failed"
			? [
					{ action: "retry_queue", label: "Retry queue" },
					{ action: "cancel_queue", label: "Cancel queue" },
				]
			: [{ action: "cancel_queue", label: "Cancel queue" }];
	}
	if (conversation.status === "open") {
		return [
			{ action: "set_status", status: "completed", label: "Complete" },
			{ action: "set_status", status: "abandoned", label: "Abandon" },
			{ action: "queue_thread", status: "completed", label: "Queue complete" },
			{ action: "queue_thread", status: "abandoned", label: "Queue abandon" },
		];
	}
	return [{ action: "set_status", status: "open", label: "Reopen" }];
}

function formatThreadContext(conversation) {
	const channel =
		conversation.root?.channel ??
		state.page?.threads?.find((t) => t.id === state.thread)?.channel ??
		"";
	const lines = [
		`Agent Comms thread ${state.thread}${channel ? ` (#${channel})` : ""} · status: ${conversation.status}`,
	];
	if (conversation.summary?.text) {
		lines.push("", "## Summary", conversation.summary.text);
	}
	if (conversation.root) {
		lines.push(
			"",
			`## Root (${conversation.root.author})`,
			conversation.root.text,
		);
	}
	for (const reply of conversation.replies ?? []) {
		lines.push("", `## Reply (${reply.author})`, reply.text);
	}
	return lines.join("\n");
}

function currentThreadChannel(conversation) {
	return (
		conversation?.root?.channel ??
		state.page?.threads?.find((t) => t.id === state.thread)?.channel ??
		""
	);
}

export function createComposeController({
	onThreadPosted,
	onThreadUpdated,
	onThreadDeleted,
}) {
	let newThreadInvocationId = crypto.randomUUID();
	let replyInvocationId = crypto.randomUUID();
	let adminInvocationId = crypto.randomUUID();
	let pendingAdmin = null;
	let modelsCatalog = [];

	function syncAuthorInput() {
		$("author-label").value = state.actor;
	}

	$("author-label").onchange = () => {
		if (!setAuthor($("author-label").value)) {
			$("status").textContent =
				"Author label must be 1 to 64 letters, digits, underscores, or hyphens.";
			syncAuthorInput();
			return;
		}
		syncAuthorInput();
		$("status").textContent = "";
	};

	function openNewThreadPanel() {
		if (!state.board) return;
		const channelInput = $("new-thread-channel");
		if (!channelInput.value.trim()) {
			channelInput.value =
				state.channel || state.detail?.channels?.[0]?.name || "general";
		}
		$("new-thread-panel").hidden = false;
		$("new-thread-text").focus();
	}

	function closeNewThreadPanel(resetDraft = false) {
		$("new-thread-panel").hidden = true;
		if (resetDraft) {
			$("new-thread-text").value = "";
			$("new-thread-notify").value = "";
			newThreadInvocationId = crypto.randomUUID();
		}
	}

	$("new-thread-btn").onclick = () => {
		if ($("new-thread-panel").hidden) openNewThreadPanel();
		else closeNewThreadPanel(false);
	};
	$("new-thread-cancel").onclick = () => closeNewThreadPanel(false);

	$("new-thread-text").onkeydown = (event) => {
		if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
			event.preventDefault();
			$("new-thread-form").requestSubmit();
		}
	};

	$("new-thread-form").onsubmit = (event) => {
		event.preventDefault();
		void run(async () => {
			const channel = $("new-thread-channel").value.trim();
			const text = $("new-thread-text").value;
			const notify = parseNotify($("new-thread-notify").value);
			if (!channel) throw new Error("Channel is required.");
			if (!text.trim()) throw new Error("Message cannot be empty.");
			const result = await mutate("POST", "/api/call", {
				board_id: state.board,
				author: getAuthor(),
				invocation_id: newThreadInvocationId,
				request: {
					action: "post",
					channel,
					text,
					...(notify.length ? { notify } : {}),
				},
			});
			closeNewThreadPanel(true);
			await onThreadPosted(result.thread_id, channel);
		});
	};

	function closeAdminPanel() {
		pendingAdmin = null;
		$("admin-panel").hidden = true;
		$("admin-comment").value = "";
		$("admin-confirm").classList.remove("danger-button");
	}

	function openAdminPanel(choice) {
		pendingAdmin = choice;
		adminInvocationId = crypto.randomUUID();
		const confirmBtn = $("admin-confirm");
		if (choice.action === "delete_thread") {
			$("admin-prompt").textContent =
				"Permanently delete this thread, all replies, and any saved summary?";
			$("admin-comment-wrap").hidden = true;
			confirmBtn.textContent = "Delete permanently";
			confirmBtn.classList.add("danger-button");
		} else {
			const promptText =
				choice.action === "set_status" && choice.status === "open"
					? "Reopen this thread for new replies:"
					: choice.action === "queue_thread"
						? `Queue background summary & mark ${choice.status}:`
						: `Mark thread ${choice.status} and save summary:`;
			$("admin-prompt").textContent = promptText;
			$("admin-comment-wrap").hidden = false;
			$("admin-comment").value =
				choice.action === "set_status" && choice.status === "open"
					? "Reopened for follow-up"
					: "";
			confirmBtn.textContent = choice.label;
			confirmBtn.classList.remove("danger-button");
		}
		$("admin-panel").hidden = false;
		if (choice.action === "delete_thread") confirmBtn.focus();
		else $("admin-comment").focus();
	}

	$("admin-cancel").onclick = () => closeAdminPanel();

	$("admin-form").onsubmit = (event) => {
		event.preventDefault();
		if (!pendingAdmin || !state.thread) return;
		const choice = pendingAdmin;
		void run(async () => {
			if (choice.action === "delete_thread") {
				await mutate("POST", "/api/admin", {
					board_id: state.board,
					author: getAuthor(),
					invocation_id: adminInvocationId,
					operation: { op: "delete_thread", thread_id: state.thread },
				});
				closeAdminPanel();
				await onThreadDeleted();
				return;
			}
			const comment = $("admin-comment").value;
			if (!comment.trim()) throw new Error("Comment is required.");
			await mutate("POST", "/api/admin", {
				board_id: state.board,
				author: getAuthor(),
				invocation_id: adminInvocationId,
				operation: {
					op: choice.action,
					thread_id: state.thread,
					status: choice.status,
					comment,
				},
			});
			closeAdminPanel();
			await onThreadUpdated();
		});
	};

	$("reply-text").onkeydown = (event) => {
		if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
			event.preventDefault();
			$("reply-form").requestSubmit();
		}
	};

	$("reply-form").onsubmit = (event) => {
		event.preventDefault();
		if (!state.thread) return;
		void run(async () => {
			const text = $("reply-text").value;
			const notify = parseNotify($("reply-notify").value);
			if (!text.trim()) throw new Error("Reply cannot be empty.");
			await mutate("POST", "/api/call", {
				board_id: state.board,
				author: getAuthor(),
				invocation_id: replyInvocationId,
				request: {
					action: "reply",
					thread: state.thread,
					text,
					...(notify.length ? { notify } : {}),
				},
			});
			$("reply-text").value = "";
			$("reply-notify").value = "";
			replyInvocationId = crypto.randomUUID();
			await onThreadUpdated();
		});
	};

	$("reply-reopen").onclick = () =>
		openAdminPanel({ action: "set_status", status: "open", label: "Reopen" });

	function renderHandoff(conversation) {
		const bar = $("thread-handoff");
		if (!conversation || !state.thread) {
			bar.hidden = true;
			bar.replaceChildren();
			return;
		}
		const channel = currentThreadChannel(conversation);
		const prompt = `Read board thread ${state.thread}${channel ? ` in #${channel}` : ""} and help with it.`;
		const copyBtn = node("button", "", "Copy ref");
		copyBtn.type = "button";
		copyBtn.onclick = () => {
			void navigator.clipboard?.writeText(prompt);
			flashButton(copyBtn, "Copied", "Copy ref");
		};
		const buttons = [copyBtn];
		const host = getHost();
		if (host?.canUpdateContext) {
			const attachBtn = node("button", "", "Attach to prompt");
			attachBtn.type = "button";
			attachBtn.onclick = () =>
				void run(async () => {
					await host.updateModelContext(formatThreadContext(conversation));
					flashButton(attachBtn, "Attached", "Attach to prompt");
				});
			buttons.push(attachBtn);
		}
		if (host?.canSendMessage) {
			const askBtn = node("button", "", "Ask in chat");
			askBtn.type = "button";
			askBtn.onclick = () =>
				void run(async () => {
					await host.sendMessage(prompt);
					flashButton(askBtn, "Sent", "Ask in chat");
				});
			const spawnBtn = node("button", "", "New agent");
			spawnBtn.type = "button";
			spawnBtn.onclick = () =>
				void run(async () => {
					await host.sendMessage(prompt, { target: "new" });
					flashButton(spawnBtn, "Started", "New agent");
				});
			buttons.push(askBtn, spawnBtn);
		}
		bar.replaceChildren(...buttons);
		bar.hidden = false;
	}

	function renderThreadActions(conversation) {
		const bar = $("thread-actions");
		if (!conversation || !state.thread) {
			bar.hidden = true;
			bar.replaceChildren();
			return;
		}
		const buttons = statusChoices(conversation).map((choice) => {
			const button = node("button", "", choice.label);
			button.type = "button";
			button.onclick = () => {
				if (
					choice.action === "cancel_queue" ||
					choice.action === "retry_queue"
				) {
					void run(async () => {
						await mutate("POST", "/api/admin", {
							board_id: state.board,
							author: getAuthor(),
							operation: { op: choice.action, thread_id: state.thread },
						});
						await onThreadUpdated();
					});
					return;
				}
				openAdminPanel(choice);
			};
			return button;
		});
		const delBtn = node("button", "danger-button", "Delete");
		delBtn.type = "button";
		delBtn.onclick = () =>
			openAdminPanel({ action: "delete_thread", label: "Delete" });
		buttons.push(delBtn);
		bar.replaceChildren(...buttons);
		bar.hidden = false;
	}

	function syncConversationControls() {
		const conversation = state.conversation;
		if (!conversation || !state.thread) {
			closeAdminPanel();
			$("thread-handoff").hidden = true;
			$("thread-actions").hidden = true;
			$("reply-panel").hidden = true;
			return;
		}
		renderHandoff(conversation);
		renderThreadActions(conversation);
		$("reply-panel").hidden = false;
		const isOpen = conversation.status === "open";
		$("reply-form").hidden = !isOpen;
		$("reply-closed").hidden = isOpen;
		$("reply-closed-label").textContent = isOpen
			? ""
			: `Thread is ${conversation.status}. Reopen it to post a reply.`;
	}

	function populateReasoning(selectedModel, selectedReasoning) {
		const found = modelsCatalog.find(
			(item) => `${item.provider}/${item.model}` === selectedModel,
		);
		const levels = found?.reasoning_levels?.length
			? found.reasoning_levels
			: REASONING_LEVELS;
		$("settings-reasoning").replaceChildren(
			node("option", "", "Default"),
			...levels.map((level) => {
				const option = node("option", "", level);
				option.value = level;
				return option;
			}),
		);
		$("settings-reasoning").firstChild.value = "";
		$("settings-reasoning").value =
			selectedReasoning && levels.includes(selectedReasoning)
				? selectedReasoning
				: "";
	}

	async function openSettingsPanel() {
		$("settings-panel").hidden = false;
		$("settings-note").textContent = "Loading models and settings...";
		const [settings, catalog] = await Promise.all([
			api("/api/settings"),
			api("/api/models").catch(() => ({ models: [] })),
		]);
		modelsCatalog = Array.isArray(catalog?.models) ? catalog.models : [];
		const currentModel = settings?.summary?.model ?? "";
		const currentReasoning = settings?.summary?.reasoning ?? "";
		const modelSelect = $("settings-model");
		modelSelect.replaceChildren(
			node("option", "", "Disabled (no automatic summaries)"),
			...modelsCatalog.map((entry) => {
				const ref = `${entry.provider}/${entry.model}`;
				const option = node("option", "", `${ref} (${entry.name})`);
				option.value = ref;
				return option;
			}),
		);
		modelSelect.firstChild.value = "";
		if (
			currentModel &&
			!modelsCatalog.some(
				(entry) => `${entry.provider}/${entry.model}` === currentModel,
			)
		) {
			const custom = node("option", "", `${currentModel} (configured)`);
			custom.value = currentModel;
			modelSelect.append(custom);
		}
		modelSelect.value = currentModel;
		populateReasoning(currentModel, currentReasoning);
		$("settings-note").textContent = modelsCatalog.length
			? ""
			: "No authenticated Pi summary models detected.";
	}

	$("settings-model").onchange = () => {
		populateReasoning($("settings-model").value, "");
	};

	$("open-settings").onclick = () => {
		if (!$("settings-panel").hidden) {
			$("settings-panel").hidden = true;
			return;
		}
		void run(() => openSettingsPanel());
	};

	$("settings-close").onclick = () => {
		$("settings-panel").hidden = true;
	};

	$("settings-form").onsubmit = (event) => {
		event.preventDefault();
		void run(async () => {
			const model = $("settings-model").value;
			const reasoning = $("settings-reasoning").value;
			await mutate("PUT", "/api/settings", {
				summary: model ? { model, ...(reasoning ? { reasoning } : {}) } : null,
			});
			$("settings-note").textContent = "Saved.";
		});
	};

	function hasActiveInput() {
		const active = document.activeElement;
		if (!active) return false;
		const ids = [
			"new-thread-channel",
			"new-thread-text",
			"new-thread-notify",
			"reply-text",
			"reply-notify",
			"admin-comment",
			"author-label",
		];
		return (
			ids.includes(active.id) ||
			!$("admin-panel").hidden ||
			!$("new-thread-panel").hidden
		);
	}

	return {
		syncAuthorInput,
		syncConversationControls,
		hasActiveInput,
		resetReplyDraft: () => {
			replyInvocationId = crypto.randomUUID();
		},
	};
}
