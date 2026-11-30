import { type ColorInput, RGBA, type ThemeMode } from "@opentui/core";

export type PaneName = "navigation" | "threads" | "discussion";

export interface Palette {
	surface: ColorInput;
	body: ColorInput;
	muted: ColorInput;
	divider: ColorInput;
	notice: ColorInput;
	accents: Record<PaneName, ColorInput>;
	selection: ColorInput;
	trail: ColorInput;
	searchSelection: { foreground: ColorInput; background: ColorInput };
	monochrome: boolean;
}

const dark: Palette = {
	surface: "#1c2028",
	body: "#cdd3de",
	muted: "#a1acc0",
	divider: "#657286",
	notice: "#efb8a6",
	accents: { navigation: "#a5c5b1", threads: "#a4bee2", discussion: "#c0b3d6" },
	selection: "#334052",
	trail: "#282f3d",
	searchSelection: { foreground: "#1c2028", background: "#a4bee2" },
	monochrome: false,
};

const light: Palette = {
	surface: "#edf0f3",
	body: "#364254",
	muted: "#4d5c70",
	divider: "#7b8799",
	notice: "#973f37",
	accents: { navigation: "#325d4c", threads: "#355d8d", discussion: "#624c7a" },
	selection: "#cddcf0",
	trail: "#dce4ef",
	searchSelection: { foreground: "#edf0f3", background: "#355d8d" },
	monochrome: false,
};

export function viewerPalette(mode: ThemeMode | null): Palette {
	if (!process.env["NO_COLOR"]) return mode === "light" ? light : dark;
	const body = RGBA.defaultForeground();
	const surface = RGBA.defaultBackground();
	return {
		surface,
		body,
		muted: body,
		divider: body,
		notice: body,
		accents: { navigation: body, threads: body, discussion: body },
		selection: surface,
		trail: surface,
		searchSelection: { foreground: surface, background: body },
		monochrome: true,
	};
}
