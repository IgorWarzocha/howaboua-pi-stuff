import {
	type Dirent,
	existsSync,
	readdirSync,
	readFileSync,
	realpathSync,
	statSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
	parseSkillDocument,
	parseStandaloneSkillDocument,
	validateSkill,
} from "./skill-document.js";

type SkillCategory = string | undefined;

export interface CatalogSkill {
	name: string;
	description: string;
	packageName: string;
	category: SkillCategory;
	directory: string;
	path: string;
	// Pi can supply metadata without loading the body.
	body?: string;
}

export function directoryEntries(directory: string): Dirent[] {
	return readdirSync(directory, { withFileTypes: true })
		.sort((left, right) => left.name.localeCompare(right.name))
		.filter((entry) => !entry.name.startsWith("."));
}

export function entryKind(
	entry: Dirent,
	path: string,
): "directory" | "file" | undefined {
	if (entry.isDirectory()) return "directory";
	if (entry.isFile()) return "file";
	if (!entry.isSymbolicLink()) return undefined;
	try {
		const target = statSync(path);
		if (target.isDirectory()) return "directory";
		if (target.isFile()) return "file";
	} catch {
		return undefined;
	}
	return undefined;
}

export function isWithin(root: string, path: string): boolean {
	const child = relative(root, path);
	return (
		child === "" ||
		(!child.startsWith(`..${sep}`) && child !== ".." && !isAbsolute(child))
	);
}

function loadSkill(
	directory: string,
	packageName: string,
	category: SkillCategory,
	hiddenPaths: ReadonlySet<string> | undefined,
): CatalogSkill | null | undefined {
	const path = join(directory, "SKILL.md");
	if (!existsSync(path)) return undefined;
	const label = basename(directory);
	let document;
	if (!hiddenPaths) {
		const realPath = realpathSync(path);
		if (
			!isWithin(realpathSync(directory), realPath) ||
			!statSync(realPath).isFile()
		)
			return null;
		document = parseStandaloneSkillDocument(
			readFileSync(realPath, "utf8"),
			packageName,
		);
		if (!document) return null;
	} else {
		if (hiddenPaths.has(resolve(path))) return null;
		document = parseSkillDocument(readFileSync(path, "utf8"), packageName);
	}
	const skill = {
		name: document.frontmatter.name || label,
		description: document.frontmatter.description ?? "",
		packageName,
		category,
		directory: resolve(directory),
		path: resolve(path),
		body: document.body,
	};
	validateSkill(skill);
	return skill;
}

function categoryRank(category: SkillCategory): number {
	if (!category) return 0;
	if (category === "session") return 1;
	return 2;
}

export function sortSkills(skills: CatalogSkill[]): CatalogSkill[] {
	return skills.sort(
		(left, right) =>
			categoryRank(left.category) - categoryRank(right.category) ||
			(left.category ?? "").localeCompare(right.category ?? "") ||
			left.name.localeCompare(right.name),
	);
}

function* memberDirectories(root: string) {
	for (const entry of directoryEntries(root)) {
		const directory = join(root, entry.name);
		if (entryKind(entry, directory) !== "directory") continue;
		yield { name: entry.name, directory };
	}
}

// Pi supplies its own visibility rules. In standalone use, the configured
// directory selects membership and may explicitly link to complete packages.
export function discoverDirectorySkills(
	root: string,
	hiddenPaths?: ReadonlySet<string>,
): CatalogSkill[] {
	if (hiddenPaths && !existsSync(root)) return [];
	const skills: CatalogSkill[] = [];
	for (const { name, directory } of memberDirectories(root)) {
		const directSkill = loadSkill(directory, name, undefined, hiddenPaths);
		if (directSkill !== undefined) {
			if (directSkill) skills.push(directSkill);
			continue;
		}
		if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
			throw new Error(
				`${name}: category names must contain only lowercase letters, numbers, and single hyphens`,
			);
		}
		for (const child of memberDirectories(directory)) {
			const skill = loadSkill(
				child.directory,
				`${name}/${child.name}`,
				name,
				hiddenPaths,
			);
			if (skill) skills.push(skill);
		}
	}

	const names = new Map<string, string>();
	for (const skill of skills) {
		const existing = names.get(skill.name);
		if (existing) {
			throw new Error(
				`Duplicate skill name "${skill.name}" in packages ${existing} and ${skill.packageName}`,
			);
		}
		names.set(skill.name, skill.packageName);
	}
	return sortSkills(skills);
}
