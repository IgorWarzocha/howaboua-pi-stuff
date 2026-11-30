import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { registerVoiceTool } from "@howaboua/pi-live-voice/tools";

export default function (pi: ExtensionAPI) {
	registerVoiceTool(pi, {
		name: "current_time",
		description: "Current time in an optional IANA time zone",
		parameters: obj({ timeZone: opt(str()) }, { open: false }),
		execute({ timeZone }) {
			const formatter = new Intl.DateTimeFormat("en-GB", {
				dateStyle: "full",
				timeStyle: "long",
				...(timeZone ? { timeZone } : {}),
			});
			return {
				time: formatter.format(new Date()),
				timeZone: formatter.resolvedOptions().timeZone,
			};
		},
	});
}
