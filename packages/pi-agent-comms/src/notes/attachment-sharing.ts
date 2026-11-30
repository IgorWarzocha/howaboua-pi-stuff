import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
	contextStorageAgentName,
	contextTargetAgent,
} from "./agent-identity.js";
import { readAttachmentSnapshot } from "./attachment-snapshot.js";
import type { ContextSharingService } from "./context-sharing.js";
import { noteResult } from "./note-result.js";
import { exportNotesSnapshot } from "./notes.js";

export function createAttachmentSharing(
	describe: ContextSharingService["describe"],
) {
	return {
		exportAttachmentNotes(ctx) {
			const identity = describe(ctx);
			if (!identity)
				throw new Error("Checkpoint export requires notes-based continuity");
			const snapshot = exportNotesSnapshot(
				ctx.sessionManager.getBranch(),
				identity.agentName,
			);
			return {
				...snapshot,
				files: snapshot.files.filter(
					(file) =>
						contextTargetAgent(
							"notes",
							{ path: file.path },
							identity.agentName,
						) === identity.agentName,
				),
			};
		},
		validateAttachmentNotes(snapshot, identity) {
			readAttachmentSnapshot(snapshot, {
				action: "list_files_by_prefix",
				prefix: `${identity.agentName}/notes`,
			});
			if (
				!snapshot ||
				typeof snapshot !== "object" ||
				!("files" in snapshot) ||
				!Array.isArray(snapshot.files) ||
				snapshot.files.some(
					(file: unknown) =>
						!file ||
						typeof file !== "object" ||
						!("path" in file) ||
						typeof file.path !== "string" ||
						![identity.agentName, contextStorageAgentName(identity)].includes(
							contextTargetAgent(
								"notes",
								{ path: file.path },
								identity.agentName,
							),
						),
				)
			)
				throw new Error(
					"Retained checkpoint belongs to a different notes owner",
				);
		},
		parseAttachmentNotes(input, identity) {
			if (!Array.isArray(input))
				throw new Error("Invalid persisted checkpoint entries");
			const entries: SessionEntry[] = input.map((entry: unknown) => {
				if (
					!entry ||
					typeof entry !== "object" ||
					!("type" in entry) ||
					!(
						(entry.type === "custom" &&
							"customType" in entry &&
							typeof entry.customType === "string" &&
							"data" in entry) ||
						(entry.type === "branch_summary" && "details" in entry)
					)
				)
					throw new Error("Invalid persisted checkpoint entry");
				return entry as SessionEntry;
			});
			const snapshot = exportNotesSnapshot(entries, identity.agentName);
			return {
				...snapshot,
				files: snapshot.files.filter(
					(file) =>
						contextTargetAgent(
							"notes",
							{ path: file.path },
							identity.agentName,
						) === identity.agentName,
				),
			};
		},
		readAttachmentNotes(snapshot, params, annotation) {
			const details = readAttachmentSnapshot(snapshot, params);
			return {
				...noteResult({ ...details, ...annotation }),
				details: { codexHistoryNotes: { ...details, ...annotation } },
			};
		},
	} satisfies Pick<
		ContextSharingService,
		| "exportAttachmentNotes"
		| "validateAttachmentNotes"
		| "parseAttachmentNotes"
		| "readAttachmentNotes"
	>;
}
