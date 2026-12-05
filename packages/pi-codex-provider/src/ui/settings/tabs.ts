export const SETTINGS_TABS = [
	{ id: "openai", label: "OpenAI" },
	{ id: "context", label: "Context" },
	{ id: "usage", label: "Usage" },
	{ id: "about", label: "About" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

export function parseSettingsTab(value: string): SettingsTab | undefined {
	return SETTINGS_TABS.find((tab) => tab.id === value)?.id;
}
