import { getSelectListTheme } from "@earendil-works/pi-coding-agent";
import {
	getKeybindings,
	Input,
	Key,
	matchesKey,
	SelectList,
	type SelectItem,
	type SettingItem,
} from "@earendil-works/pi-tui";
import { parseModelReference } from "../config/model-reference.ts";
import type { ProviderSettingsContext } from "../types.ts";

export const CURRENT_PI_MODEL = { value: "current", label: "Current Pi model" };
export const CONTEXT_OFF = { value: "off", label: "Off" };
export const DEFAULT_MODEL = { value: "default", label: "Default" };

export function textModelPicker(
	context: ProviderSettingsContext,
	title: string,
	shortcuts: readonly SelectItem[],
): NonNullable<SettingItem["submenu"]> {
	return (current, back) => {
		const catalogue = new Map(
			context.ctx.modelRegistry
				.getAvailable()
				.filter((model) => model.input.includes("text"))
				.map((model) => {
					const value = `${model.provider}/${model.id}`;
					return [value, { value, label: value }];
				}),
		);
		const options = [
			...shortcuts,
			...Array.from(catalogue.values()).sort((a, b) =>
				a.value.localeCompare(b.value),
			),
		];
		const saved =
			shortcuts.find((item) => item.label === current)?.value ?? current;
		if (parseModelReference(saved) && !catalogue.has(saved))
			options.push({ value: saved, label: `${saved} (saved)` });
		const theme = getSelectListTheme();
		const input = new Input();
		input.focused = true;
		const buildList = () => {
			const query = input.getValue().trim();
			const filter = query.toLowerCase();
			const matches = options.filter((item) =>
				item.label.toLowerCase().includes(filter),
			);
			if (
				parseModelReference(query) &&
				!matches.some((item) => item.value === query)
			)
				matches.push({ value: query, label: `Use ${query}` });
			const list = new SelectList(matches, 8, {
				...theme,
				noMatch: () => theme.noMatch("No matching text models"),
			});
			list.onSelect = (item) => back(item.value);
			list.onCancel = () => back();
			if (!query)
				list.setSelectedIndex(
					matches.findIndex((item) => item.value === saved),
				);
			return list;
		};
		let list = buildList();
		return {
			render: (width) => [
				context.theme.bold(title),
				...input.render(width),
				...list.render(width),
			],
			invalidate() {
				input.invalidate();
				list.invalidate();
			},
			handleInput(data) {
				const kb = getKeybindings();
				const keys = [
					"tui.select.up",
					"tui.select.down",
					"tui.select.confirm",
					"tui.select.cancel",
				] as const;
				if (
					keys.some((key) => kb.matches(data, key)) ||
					matchesKey(data, Key.pageUp) ||
					matchesKey(data, Key.pageDown)
				) {
					list.handleInput(data);
				} else {
					const before = input.getValue();
					input.handleInput(data);
					if (before !== input.getValue()) list = buildList();
				}
			},
		};
	};
}
