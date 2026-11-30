import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerCodexProvider } from "./extension/register.ts";

export default function codexProvider(pi: ExtensionAPI): void {
	registerCodexProvider(pi);
}
