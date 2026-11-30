import {
	getSelectListTheme,
	type Theme,
} from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Key,
	matchesKey,
	SelectList,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";

export interface AudioDeviceChoice {
	id: string;
	label: string;
	description?: string | undefined;
}

export function createAudioDevicePicker(options: {
	title: string;
	current: string | undefined;
	loadDevices(signal: AbortSignal): Promise<AudioDeviceChoice[]>;
	done(value?: string): void;
	theme: Theme;
	requestRender(): void;
	footerHint?: string | undefined;
}): Component {
	const abort = new AbortController();
	let select: SelectList | undefined;
	let failure: string | undefined;
	let closed = false;
	const finish = (value?: string) => {
		closed = true;
		abort.abort();
		options.done(value);
	};
	void options
		.loadDevices(abort.signal)
		.then((devices) => {
			if (closed) return;
			const choices: Array<{
				value: string;
				label: string;
				description?: string;
			}> = [
				{ value: "", label: "System default" },
				...devices.map((device) => ({
					value: device.id,
					label: device.label,
					...(device.description !== undefined
						? { description: device.description }
						: {}),
				})),
			];
			const current = options.current ?? "";
			if (current && !devices.some((device) => device.id === current)) {
				choices.push({
					value: current,
					label: `${current} (saved, unavailable)`,
				});
			}
			select = new SelectList(choices, 8, getSelectListTheme());
			select.setSelectedIndex(
				Math.max(
					0,
					choices.findIndex((choice) => choice.value === current),
				),
			);
			select.onSelect = (item) => finish(item.value);
			select.onCancel = () => finish();
			options.requestRender();
		})
		.catch((error: unknown) => {
			if (closed) return;
			failure = `${error instanceof Error ? error.message : "Could not list native audio devices"}. Saved selection unchanged · Esc to return`;
			options.requestRender();
		});
	return {
		render: (width) => [
			...wrapTextWithAnsi(options.theme.bold(options.title), width),
			"",
			...(select
				? select.render(width)
				: wrapTextWithAnsi(
						failure ?? "Loading audio devices… · Esc to cancel",
						width,
					)),
			...(options.footerHint
				? ["", ...wrapTextWithAnsi(options.footerHint, width)]
				: []),
		],
		invalidate: () => select?.invalidate(),
		handleInput: (data) => {
			if (matchesKey(data, Key.escape)) finish();
			else select?.handleInput(data);
		},
	};
}
