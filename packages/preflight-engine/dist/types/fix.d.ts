import type { ApplyFixInput, ApprovedFact, PreflightDocument, ScanResult } from "./types";
/**
 * Apply an approved correction to one document and return the full list of
 * documents with that one replaced by a revised working copy.
 *
 * - The uploaded document is never modified. The working copy keeps its
 *   original pages and source in `original`, and logs each change in `corrections`.
 * - The excerpt must still be present exactly as it was found, or the call
 *   rejects with a PreflightError and nothing changes.
 * - Only the characters that differ between the excerpt and the replacement
 *   are edited, so surrounding markup in HTML is preserved.
 * - A PDF's bytes are not changed. Its working copy holds the corrected text,
 *   and exportCorrections() produces a patch list with page references.
 */
export declare function applyFix(input: ApplyFixInput): Promise<PreflightDocument[]>;
/** Apply a correction, then scan the revised workspace so the caller can show the new state at once. */
export declare function applyFixAndRescan(input: ApplyFixInput & {
    approvedFacts: ApprovedFact[];
    asOf?: string;
}): Promise<{
    documents: PreflightDocument[];
    scanResult: ScanResult;
}>;
export interface ExportedFile {
    filename: string;
    mimeType: string;
    content: string;
    /** What this file is, in words the UI can show next to the download. */
    description: string;
}
/**
 * Export a corrected document.
 *
 * HTML and text documents are exported as the corrected file. A PDF cannot be
 * rewritten here, so its export is a correction patch: a list of the changes
 * to make, each with its page number. The description says so plainly.
 */
export declare function exportDocument(document: PreflightDocument): ExportedFile;
/** A human-readable list of every correction applied to a document, for review or hand-off. */
export declare function exportCorrections(document: PreflightDocument): ExportedFile;
