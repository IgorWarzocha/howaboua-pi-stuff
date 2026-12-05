import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_DIR_NAME, defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { compile, obj, opt, str } from "@earendil-works/pi-schema";
import { Container, Text } from "@earendil-works/pi-tui";
import { type PetRuntime, resolvePetRuntime } from "../src/pet-storage.ts";
import { type PetCatalog, type PetState, parseActionName, parseNote } from "../src/protocol/index.ts";
import { registerPetDevices } from "./desktop-command.ts";
import { LIVE_VOICE_REQUIRED_TOOL_MESSAGE, LIVE_VOICE_REQUIRED_USER_MESSAGE } from "./live-voice.ts";
import { registerRemoteApp } from "./remote-app.ts";

const PetParameters = obj(
  {
    action: opt(
      str({
        minLength: 1,
        maxLength: 64,
        description: 'Reaction name, or "list" to return available names',
      }),
    ),
    note: opt(str({ minLength: 1, maxLength: 280, description: "Short visible context" })),
  },
  { open: true },
);
const checkParameters = compile(PetParameters).check;
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

function registerPetRuntime(pi: ExtensionAPI, runtime: PetRuntime) {
  const appRoot = runtime.root;
  const catalog: PetCatalog = runtime.catalog;
  let state: PetState = { schemaVersion: 1, pet: catalog.id, revision: 1, action: catalog.defaultAction };
  const listeners = new Set<(update: { state: PetState }) => void>();
  const registration = registerRemoteApp(pi, {
    id: "pi-pet",
    root: appRoot,
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });

  function setAction(action: string, note?: string): PetState {
    const requested = parseActionName(action);
    const resolved = catalog.actions[requested] ? requested : catalog.aliases[requested];
    if (!(resolved && catalog.actions[resolved])) {
      throw new Error(`Unknown pet action ${requested}. Call pet_show({}) for available reactions, then retry.`);
    }
    state = {
      schemaVersion: 1,
      pet: catalog.id,
      revision: state.revision + 1,
      action: resolved,
      ...(note ? { note } : {}),
    };
    for (const listener of listeners) listener({ state });
    return state;
  }

  const tool = defineTool({
    name: "pet_show",
    label: "Pet",
    description: "Show a named reaction on the connected Pi Pet",
    promptGuidelines: ["pet_show: sparingly; routine task activity animates automatically"],
    parameters: PetParameters,
    async execute(_toolCallId, params) {
      if (!checkParameters(params)) throw new Error("Invalid arguments. Call pet_show({}) for valid arguments.");
      if (params.action === undefined || params.action === "list") {
        const actions = Object.keys(catalog.actions).sort().join(", ");
        const aliases = Object.entries(catalog.aliases)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([alias, target]) => `${alias}=${target}`)
          .join(", ");
        return {
          content: [
            {
              type: "text",
              text: `${params.action === undefined ? 'pet_show({ action: "<reaction>", note?: "<short context>" })\n' : ""}${catalog.displayName} actions: ${actions}${aliases ? `\nAliases: ${aliases}` : ""}`,
            },
          ],
          details: state,
        };
      }
      if (!registration.available) {
        throw new Error(LIVE_VOICE_REQUIRED_TOOL_MESSAGE);
      }
      const next = setAction(params.action, parseNote(params.note));
      return {
        content: [{ type: "text", text: `Pet reaction set to ${next.action}.` }],
        details: next,
      };
    },
    renderCall(args, theme) {
      const action = checkParameters(args) ? args.action : undefined;
      return new Text(`${theme.fg("toolTitle", theme.bold("Pet"))} ${theme.fg("muted", action ?? "discover")}`, 0, 0);
    },
    renderResult(result, _options, theme, renderContext) {
      if (!renderContext.isError) return new Container();
      const message = result.content.find((part) => part.type === "text")?.text || "Pet reaction failed.";
      return new Text(theme.fg("error", message), 0, 0);
    },
  });
  pi.registerTool(tool);
  pi.on("agent_settled", () => {
    if (state.action !== catalog.defaultAction) setAction(catalog.defaultAction);
  });
  return { available: registration.available, tool };
}

export default async function piPetExtension(pi: ExtensionAPI): Promise<void> {
  let current: ReturnType<typeof registerPetRuntime> | undefined;
  let refresh = () => {};
  try {
    const { adaptToolForCodeMode, registerCodeModeExtensionTools } =
      await import("@howaboua/pi-codex-conversion/code-mode");
    const codeRegistration = registerCodeModeExtensionTools(pi, () => [
      ...(current ? [adaptToolForCodeMode(current.tool, { discovery: "help", deferLoading: true })] : []),
    ]);
    refresh = codeRegistration.refresh;
    pi.on("session_shutdown", () => codeRegistration.unregister());
  } catch (error) {
    if (
      !(
        error instanceof Error &&
        "code" in error &&
        ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND", "ERR_PACKAGE_PATH_NOT_EXPORTED"].includes(String(error.code)) &&
        error.message.includes("@howaboua/pi-codex-conversion")
      )
    )
      throw error;
  }

  registerPetDevices(pi);
  pi.on("session_start", (_event, ctx) => {
    const resolution = resolvePetRuntime(packageRoot, join(ctx.cwd, CONFIG_DIR_NAME, "pi-pet.json"));
    for (const warning of resolution.warnings) {
      if (ctx.hasUI) ctx.ui.notify(`Pi Pet ${warning}`, "warning");
    }
    current = registerPetRuntime(pi, resolution.runtime);
    refresh();
    if (!current.available && ctx.hasUI) ctx.ui.notify(LIVE_VOICE_REQUIRED_USER_MESSAGE, "error");
  });
}
