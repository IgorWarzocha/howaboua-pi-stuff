import {
	type CliRenderer,
	InputRenderable,
	InputRenderableEvents,
	type KeyEvent,
} from "@opentui/core";
import { singleLine } from "./content.ts";
import type { FormView } from "./form-view.ts";
import { text } from "./panes.ts";
import type { SummaryModel } from "./summary-client.ts";

export function showModelPicker(
	view: FormView,
	renderer: CliRenderer,
	catalog: SummaryModel[],
	current: string | undefined,
	choose: (model: SummaryModel) => void,
): (key: KeyEvent) => void {
	view.label("Summary model");
	const filter = new InputRenderable(renderer.root.ctx, {
		placeholder: "Filter models",
		maxLength: 256,
		width: "100%",
	});
	view.body.add(filter);
	const empty = text(renderer, "No matching models.", { visible: false });
	view.body.add(empty);
	const list = view.select([]);
	let visible = catalog;
	const update = () => {
		const query = filter.value.trim().toLowerCase();
		visible = catalog.filter(({ name, ref }) =>
			`${ref} ${name}`.toLowerCase().includes(query),
		);
		list.options = visible.map(({ ref }) => ({
			name: singleLine(ref),
			description: "",
		}));
		const selected = visible.findIndex((model) => model.ref === current);
		list.setSelectedIndex(Math.max(0, selected));
		empty.visible = visible.length === 0;
	};
	update();
	filter.on(InputRenderableEvents.INPUT, update);
	filter.on(InputRenderableEvents.ENTER, () => {
		const model = visible[list.getSelectedIndex()];
		if (model) choose(model);
	});
	view.setPalette();
	filter.focus();
	return (key) => {
		const { name } = key;
		if (
			name !== "up" &&
			name !== "down" &&
			name !== "pageup" &&
			name !== "pagedown"
		)
			return;
		key.preventDefault();
		if (!list.options.length) return;
		const steps = name.startsWith("page") ? Math.max(1, list.height - 1) : 1;
		if (name.endsWith("up")) list.moveUp(steps);
		else list.moveDown(steps);
	};
}
