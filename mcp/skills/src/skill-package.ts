import { Buffer } from "node:buffer";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
	type CatalogSkill,
	directoryEntries,
	entryKind,
	isWithin,
} from "./discovery.js";
import { parseSkillDocument, validateSkill } from "./skill-document.js";

function withoutMarkdownSuffix(name: string): string {
	return name.replace(/\.md$/i, "");
}

function normalizedPath(name: string): string {
	return name.replaceAll("\\", "/");
}

function stripPathPrefix(name: string, prefix: string): string {
	return name.toLowerCase().startsWith(prefix.toLowerCase())
		? name.slice(prefix.length)
		: name;
}

function referenceCandidates(name: string, skill: CatalogSkill): string[] {
	const normalized = stripPathPrefix(normalizedPath(name), "./");
	const skillRelative = stripPathPrefix(normalized, `${skill.name}/`);
	const packageRelative = stripPathPrefix(skillRelative, "references/");
	return [
		...new Set([
			normalized,
			withoutMarkdownSuffix(normalized),
			skillRelative,
			withoutMarkdownSuffix(skillRelative),
			packageRelative,
			withoutMarkdownSuffix(packageRelative),
		]),
	];
}

function findSkillByName(
	skills: CatalogSkill[],
	name: string,
): CatalogSkill | undefined {
	return (
		skills.find((skill) => skill.name === name) ??
		skills.find((skill) => skill.name === withoutMarkdownSuffix(name))
	);
}

function isOwnSkillDocument(name: string, skill: CatalogSkill): boolean {
	const normalized = stripPathPrefix(normalizedPath(name), "./").toLowerCase();
	return (
		normalized === "skill.md" ||
		normalized === `${skill.name.toLowerCase()}/skill.md` ||
		(isAbsolute(name) && resolve(name) === resolve(skill.path))
	);
}

interface SkillSelection {
	kind: "skill";
	skill: CatalogSkill;
}

interface ReferenceEntry {
	reference: string;
	qualified: string;
	path: string;
}

interface ReferenceSelection extends ReferenceEntry {
	kind: "reference";
	skill: CatalogSkill;
}

interface SkillReferenceIndex {
	byQualified: Map<string, ReferenceEntry>;
	byShort: Map<string, ReferenceEntry>;
}

type ReadSelection = SkillSelection | ReferenceSelection;
type ReferenceCatalog = Map<CatalogSkill, SkillReferenceIndex>;

function packageFiles(skill: CatalogSkill): string[] {
	const root = realpathSync(skill.directory);
	const paths: string[] = [];
	const visitedDirectories = new Set<string>();

	function listAssetEntries(directory: string): void {
		for (const entry of directoryEntries(directory)) {
			const path = join(directory, entry.name);
			if (!entryKind(entry, path)) continue;
			try {
				if (!isWithin(root, realpathSync(path))) continue;
			} catch {
				continue;
			}
			paths.push(resolve(path));
		}
	}

	function visit(directory: string): void {
		const realDirectory = realpathSync(directory);
		if (!isWithin(root, realDirectory) || visitedDirectories.has(realDirectory))
			return;
		visitedDirectories.add(realDirectory);
		for (const entry of directoryEntries(directory)) {
			const path = join(directory, entry.name);
			const kind = entryKind(entry, path);
			if (!kind) continue;
			let realPath: string;
			try {
				realPath = realpathSync(path);
			} catch {
				continue;
			}
			if (!isWithin(root, realPath)) continue;
			if (kind === "directory") {
				if (entry.name === "node_modules") continue;
				if (directory === skill.directory && entry.name === "assets")
					listAssetEntries(path);
				else visit(path);
			} else paths.push(resolve(path));
		}
	}

	visit(skill.directory);
	return paths.sort((left, right) => {
		if (left === skill.path) return -1;
		if (right === skill.path) return 1;
		return left.localeCompare(right);
	});
}

function formatSkillPaths(skill: CatalogSkill): string {
	const paths = packageFiles(skill);
	return `---\nSkill paths (${paths.length}):\n${paths.map((path) => `- ${path}`).join("\n")}`;
}

function referenceFiles(skill: CatalogSkill): string[] {
	const skillPath = resolve(skill.path);
	return packageFiles(skill).filter(
		(path) =>
			resolve(path) !== skillPath &&
			path.toLowerCase().endsWith(".md") &&
			statSync(path).isFile(),
	);
}

function referencesForSkill(
	skill: CatalogSkill,
	catalog: ReferenceCatalog,
): SkillReferenceIndex {
	const existing = catalog.get(skill);
	if (existing) return existing;
	const directoryRoot = resolve(skill.directory);
	const referencesRoot = resolve(skill.directory, "references");
	const byQualified = new Map<string, ReferenceEntry>();
	const byShort = new Map<string, ReferenceEntry>();
	const files = referenceFiles(skill);
	const inReferences = files.filter((path) => isWithin(referencesRoot, path));
	const outsideReferences = files.filter(
		(path) => !isWithin(referencesRoot, path),
	);
	for (const path of inReferences) {
		const reference = relative(referencesRoot, path)
			.replaceAll(sep, "/")
			.replace(/\.md$/i, "");
		const entry: ReferenceEntry = {
			reference,
			qualified: `references/${reference}`,
			path,
		};
		byQualified.set(entry.qualified, entry);
		byShort.set(entry.reference, entry);
	}
	for (const path of outsideReferences) {
		const reference = relative(directoryRoot, path)
			.replaceAll(sep, "/")
			.replace(/\.md$/i, "");
		const entry: ReferenceEntry = { reference, qualified: reference, path };
		byQualified.set(entry.qualified, entry);
		// Keep references/ precedence when a root Markdown file shares the same shorthand.
		if (!byShort.has(entry.reference)) byShort.set(entry.reference, entry);
	}
	const index = { byQualified, byShort };
	catalog.set(skill, index);
	return index;
}

function findReference(
	skill: CatalogSkill,
	name: string,
	catalog: ReferenceCatalog,
	preferQualified = false,
): ReferenceSelection | undefined {
	const { byQualified, byShort } = referencesForSkill(skill, catalog);
	if (isAbsolute(name)) {
		const requested = resolve(name);
		const matched = [...byQualified.values()].find(
			(entry) => resolve(entry.path) === requested,
		);
		return matched ? { kind: "reference", skill, ...matched } : undefined;
	}
	const normalized = stripPathPrefix(normalizedPath(name), "./");
	const hasSkillPrefix =
		!preferQualified &&
		normalized.toLowerCase().startsWith(`${skill.name.toLowerCase()}/`);
	const skillRelative = hasSkillPrefix
		? normalized.slice(skill.name.length + 1)
		: normalized;
	const exactSkillRelative = withoutMarkdownSuffix(skillRelative);
	const explicitReferencesPrefix = skillRelative
		.toLowerCase()
		.startsWith("references/");
	if (explicitReferencesPrefix) {
		const qualified = withoutMarkdownSuffix(
			`references/${skillRelative.slice("references/".length)}`,
		);
		const matched =
			byQualified.get(exactSkillRelative) ?? byQualified.get(qualified);
		return matched ? { kind: "reference", skill, ...matched } : undefined;
	}
	if (preferQualified || hasSkillPrefix) {
		const matched = byQualified.get(exactSkillRelative);
		if (matched) return { kind: "reference", skill, ...matched };
	}
	for (const candidate of referenceCandidates(name, skill)) {
		const matched = byShort.get(candidate) ?? byQualified.get(candidate);
		if (matched) return { kind: "reference", skill, ...matched };
	}
	return undefined;
}

function unknownReferenceForSkill(name: string, skill: CatalogSkill): never {
	throw new Error(
		`Unknown reference "${name}" for skill "${skill.name}". Use "read ${skill.name}" to inspect its reference paths`,
	);
}

function resolveExplicitSelection(
	skills: CatalogSkill[],
	name: string,
	catalog: ReferenceCatalog,
): ReadSelection | undefined {
	const normalized = stripPathPrefix(normalizedPath(name), "./");
	const lowered = normalized.toLowerCase();
	for (const skill of skills) {
		const skillPrefix = `${skill.name.toLowerCase()}/`;
		if (!lowered.startsWith(skillPrefix)) continue;
		const requested = normalized.slice(skillPrefix.length);
		if (requested.toLowerCase() === "skill.md") return { kind: "skill", skill };
		const matched = findReference(skill, requested, catalog, true);
		if (matched) return matched;
		const missingName = requested.toLowerCase().startsWith("references/")
			? requested.slice("references/".length)
			: requested;
		unknownReferenceForSkill(missingName, skill);
	}
	if (!isAbsolute(name)) return undefined;
	const requestedPath = resolve(name);
	for (const skill of skills) {
		if (requestedPath === resolve(skill.path)) return { kind: "skill", skill };
		const reference = findReference(skill, requestedPath, catalog);
		if (reference) return reference;
	}
	return undefined;
}

function resolvePrimarySelection(
	skills: CatalogSkill[],
	name: string,
	catalog: ReferenceCatalog,
): ReadSelection {
	const direct = findSkillByName(skills, name);
	if (direct) return { kind: "skill", skill: direct };
	const explicit = resolveExplicitSelection(skills, name, catalog);
	if (explicit) return explicit;
	throw new Error(
		`Unknown skill "${name}". Available: ${skills.map((skill) => skill.name).join(", ") || "none"}`,
	);
}

function resolveAdditionalSelection(
	skills: CatalogSkill[],
	name: string,
	selectedSkill: CatalogSkill,
	catalog: ReferenceCatalog,
): ReadSelection {
	const exactSkill = skills.find((skill) => skill.name === name);
	if (exactSkill) return { kind: "skill", skill: exactSkill };
	const normalized = stripPathPrefix(normalizedPath(name), "./").toLowerCase();
	const explicitSkillDoc = skills.find(
		(skill) => normalized === `${skill.name.toLowerCase()}/skill.md`,
	);
	if (explicitSkillDoc) return { kind: "skill", skill: explicitSkillDoc };
	const local = findReference(selectedSkill, name, catalog);
	if (local) return local;
	const explicit = resolveExplicitSelection(skills, name, catalog);
	if (explicit) return explicit;
	const references = skills.flatMap((skill) => {
		const reference = findReference(skill, name, catalog);
		return reference ? [reference] : [];
	});
	if (references.length === 1) return references[0] as ReferenceSelection;
	if (references.length > 1) {
		throw new Error(
			`Ambiguous reference "${name}". Use one of: ${references
				.map((reference) => `${reference.skill.name}/${reference.qualified}`)
				.join(", ")}`,
		);
	}
	throw new Error(
		`Unknown skill or reference "${name}". Use "list" for skill names or "read <skill>" to inspect reference paths`,
	);
}

function deduplicateSelections(selections: ReadSelection[]): ReadSelection[] {
	const seen = new Set<string>();
	return selections.filter((selection) => {
		const path = resolve(
			selection.kind === "skill" ? selection.skill.path : selection.path,
		);
		if (seen.has(path)) return false;
		seen.add(path);
		return true;
	});
}

interface SkillRead {
	name: string;
	skillPath: string;
	path: string;
	kind: "skill" | "reference";
}

export interface SkillReadOutput {
	output: string;
	reads: { read: SkillRead; start: number; end: number }[];
}

function readSkillBody(skill: CatalogSkill): string {
	if (skill.body !== undefined) return skill.body;
	const { body } = parseSkillDocument(
		readFileSync(skill.path, "utf8"),
		skill.packageName,
	);
	validateSkill({ ...skill, body });
	return body;
}

function formatSelections(selections: ReadSelection[]): SkillReadOutput {
	const referencesOnly = selections.every(({ kind }) => kind === "reference");
	const oneSkill =
		new Set(selections.map(({ skill }) => skill.name)).size === 1;
	const uniqueShortReferences =
		referencesOnly &&
		new Set(
			selections.map((selection) =>
				selection.kind === "reference" ? selection.reference : "",
			),
		).size === selections.length;
	const result: SkillReadOutput = { output: "", reads: [] };
	const sources: string[] = [];
	for (const selection of selections) {
		if (result.reads.length) result.output += "\n\n";
		const { skill, kind } = selection;
		const path = kind === "skill" ? skill.path : selection.path;
		const body =
			kind === "skill"
				? readSkillBody(skill)
				: readFileSync(path, "utf8").trim();
		if (selections.length > 1) {
			const label =
				kind === "skill"
					? skill.name
					: referencesOnly && oneSkill
						? uniqueShortReferences
							? selection.reference
							: selection.qualified
						: `${skill.name}/${selection.qualified}`;
			result.output += `--- ${label} ---\n`;
		}
		const start = Buffer.byteLength(result.output);
		result.output += body;
		result.reads.push({
			read: { name: skill.name, skillPath: skill.path, path, kind },
			start,
			end: Buffer.byteLength(result.output),
		});
		if (kind === "skill") result.output += `\n\n${formatSkillPaths(skill)}`;
		else sources.push(`- ${path}`);
	}
	if (sources.length)
		result.output += `\n\n---\nSources:\n${sources.join("\n")}`;
	return result;
}

export function readSkillPackage(
	skills: CatalogSkill[],
	name: string,
	selectors: string[],
): SkillReadOutput {
	const catalog: ReferenceCatalog = new Map();
	const primary = resolvePrimarySelection(skills, name, catalog);
	let selectedSkill = primary.skill;
	const additional: ReadSelection[] = [];
	for (const selector of selectors) {
		if (isOwnSkillDocument(selector, selectedSkill)) continue;
		const selection = resolveAdditionalSelection(
			skills,
			selector,
			selectedSkill,
			catalog,
		);
		additional.push(selection);
		if (selection.kind === "skill") selectedSkill = selection.skill;
	}
	const selections = deduplicateSelections(
		primary.kind === "skill" &&
			additional.length > 0 &&
			additional.every((selection) => selection.kind === "reference")
			? additional
			: [primary, ...additional],
	);
	return formatSelections(selections);
}
