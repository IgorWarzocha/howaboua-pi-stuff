import { defineTool } from "@earendil-works/pi-coding-agent";
import { compile, obj, opt, type Static, str } from "@earendil-works/pi-schema";
import { type LoadedSkill, runSkills } from "./catalog.js";

const SkillsParameters = obj({
	command: opt(str({ description: "list or read" })),
});
const checkParameters = compile(SkillsParameters).check;
type SkillsParameters = Static<typeof SkillsParameters>;

export interface SkillsToolOptions {
	globalRoot?: string;
	getLoadedSkills?(): readonly LoadedSkill[];
}

export function prepareSkillsCodeModeInput(input: unknown): SkillsParameters {
	if (
		input === undefined ||
		(input !== null &&
			typeof input === "object" &&
			Object.getPrototypeOf(input) === Object.prototype &&
			Reflect.ownKeys(input).length === 0)
	)
		return {};
	if (typeof input !== "string")
		throw new Error(
			'Expected a string command or no arguments: tools.skills() for discovery, tools.skills("read <skill>") to read',
		);
	return { command: input };
}

export function createSkillsTool(options: SkillsToolOptions = {}) {
	return defineTool({
		name: "skills",
		label: "Skills",
		description: "Load skill instructions and references",
		promptGuidelines: [
			"skills: Empty call once/session start; before work read always-applicable+task-relevant skills",
		],
		parameters: SkillsParameters,
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!checkParameters(params))
				throw new Error(
					"Invalid arguments. Call skills({}) to see the catalog and usage.",
				);
			const { output, skillReads } = runSkills(params.command ?? "", {
				...(options.globalRoot ? { globalRoot: options.globalRoot } : {}),
				projectCwd: ctx.isProjectTrusted() ? ctx.cwd : undefined,
				loadedSkills: options.getLoadedSkills?.() ?? [],
			});
			return {
				content: [{ type: "text", text: output }],
				details: { skillReads },
			};
		},
	});
}
