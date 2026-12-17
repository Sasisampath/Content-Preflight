import type { AppliedCorrection, ApplyFixInput, ApprovedFact, PreflightDocument, ScanResult } from "./types";
import { PreflightError } from "./types";
import { squash } from "./text";
import { escapeHtml } from "./ingest/html";
import { parseSource, rebuildFromSource } from "./ingest";
import { scan } from "./scan";

/** The smallest differing middle of two strings. */
function diff(before: string, after: string): { start: number; end: number; replacement: string } {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return { start: prefix, end: before.length - suffix, replacement: after.slice(prefix, after.length - suffix) };
}

/** Find the excerpt on its page, checking it is still there and not ambiguous. */
function locate(text: string, excerpt: string, hint: number): number {
  if (text.slice(hint, hint + excerpt.length) === excerpt) return hint;
  const positions: number[] = [];
  for (let at = text.indexOf(excerpt); at !== -1; at = text.indexOf(excerpt, at + 1)) positions.push(at);
  if (!positions.length) {
    throw new PreflightError("excerpt_not_found", "The text this finding refers to is no longer in the document. It may already have been changed; scan again before applying a correction.");
  }
  if (positions.length > 1) {
    throw new PreflightError("excerpt_ambiguous", "The text this finding refers to now appears more than once on the page, so the engine cannot tell which one to change. Scan again and apply the correction from the new finding.");
  }
  return positions[0];
}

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
export async function applyFix(input: ApplyFixInput): Promise<PreflightDocument[]> {
  const { documents, finding, replacementText } = input;
  const index = documents.findIndex((entry) => entry.id === finding.documentId);
  if (index < 0) throw new PreflightError("document_not_found", `No document with id ${finding.documentId} was supplied.`);
  const document = documents[index];
  if (document.type === "unsupported") throw new PreflightError("unsupported_document", "This document type cannot be corrected.");
  const page = document.pages.find((entry) => entry.number === finding.page);
  if (!page) throw new PreflightError("excerpt_not_found", `Page ${finding.page} is not in the document any more. Scan again before applying a correction.`);
  if (replacementText === finding.excerpt) throw new PreflightError("nothing_to_change", "The replacement text is the same as the current text.");
  if (!squash(replacementText)) throw new PreflightError("unsafe_edit", "A correction cannot replace a statement with nothing. Remove the text in the source document instead.");

  const at = locate(page.text, finding.excerpt, finding.span?.start ?? -1);
  const change = diff(finding.excerpt, replacementText);
  const from = at + change.start;
  const to = at + change.end;

  let revised: PreflightDocument;
  if (document.type === "pdf") {
    const pages = document.pages.map((entry) => (entry === page ? { ...entry, text: entry.text.slice(0, from) + change.replacement + entry.text.slice(to) } : entry));
    revised = { ...document, pages };
  } else {
    const source = document.source ?? "";
    const parsed = parseSource(document.type, source);
    const map = parsed.maps[parsed.pages.findIndex((entry) => entry.number === finding.page)];
    if (!map || parsed.pages.find((entry) => entry.number === finding.page)?.text !== page.text) {
      throw new PreflightError("excerpt_not_found", "The document's source no longer matches its extracted text. Ingest the file again.");
    }
    let sourceFrom: number;
    let sourceTo: number;
    if (from === to) {
      // Pure insertion: place it right after the preceding character.
      sourceFrom = sourceTo = from > 0 ? map.end[from - 1] : map.start[from];
    } else {
      sourceFrom = map.start[from];
      sourceTo = map.end[to - 1];
    }
    const touched = map.start.slice(from, to);
    if (sourceFrom < 0 || sourceTo < 0 || touched.includes(-1) || /[<>]/.test(source.slice(sourceFrom, sourceTo))) {
      throw new PreflightError("unsafe_edit", "This change would cross a markup or layout boundary (for example a table cell or a tag), so it was not applied. Edit the source document by hand.");
    }
    const insert = document.type === "html" ? escapeHtml(change.replacement) : change.replacement;
    revised = rebuildFromSource(document, source.slice(0, sourceFrom) + insert + source.slice(sourceTo));
    const after = revised.pages.find((entry) => entry.number === finding.page)?.text ?? "";
    if (!after.includes(replacementText)) {
      throw new PreflightError("unsafe_edit", "After applying the change, the corrected sentence could not be found in the document, so it was not applied.");
    }
  }

  const correction: AppliedCorrection = {
    findingId: finding.id,
    factId: finding.factId,
    page: finding.page,
    before: finding.excerpt,
    after: replacementText,
    appliedAt: new Date().toISOString(),
  };
  revised = {
    ...revised,
    ...(document.type === "pdf" ? { version: document.version, versionInfo: document.versionInfo } : {}),
    revision: document.revision + 1,
    original: document.original ?? { pages: document.pages, ...(document.source !== undefined ? { source: document.source } : {}), version: document.version },
    corrections: [...(document.corrections ?? []), correction],
  };
  return documents.map((entry, position) => (position === index ? revised : entry));
}

/** Apply a correction, then scan the revised workspace so the caller can show the new state at once. */
export async function applyFixAndRescan(input: ApplyFixInput & { approvedFacts: ApprovedFact[]; asOf?: string }): Promise<{ documents: PreflightDocument[]; scanResult: ScanResult }> {
  const documents = await applyFix(input);
  return { documents, scanResult: await scan({ documents, approvedFacts: input.approvedFacts, asOf: input.asOf }) };
}

export interface ExportedFile {
  filename: string;
  mimeType: string;
  content: string;
  /** What this file is, in words the UI can show next to the download. */
  description: string;
}

function revisedName(name: string, suffix: string, extension?: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}${suffix}${extension ?? (dot > 0 ? name.slice(dot) : "")}`;
}

/**
 * Export a corrected document.
 *
 * HTML and text documents are exported as the corrected file. A PDF cannot be
 * rewritten here, so its export is a correction patch: a list of the changes
 * to make, each with its page number. The description says so plainly.
 */
export function exportDocument(document: PreflightDocument): ExportedFile {
  const corrections = document.corrections ?? [];
  if (document.type === "pdf") {
    const patch = {
      kind: "content-preflight/pdf-correction-patch",
      document: { id: document.id, name: document.name, version: document.version },
      notice: "The original PDF has not been changed. Apply these corrections in the PDF's source file and publish a new PDF.",
      corrections: corrections.map((entry, index) => ({ number: index + 1, page: entry.page, replace: entry.before, with: entry.after, factId: entry.factId, approvedAt: entry.appliedAt })),
    };
    return {
      filename: revisedName(document.name, ".corrections", ".json"),
      mimeType: "application/json",
      content: JSON.stringify(patch, null, 2),
      description: `Correction patch for ${document.name}: ${corrections.length} change${corrections.length === 1 ? "" : "s"} with page references. The original PDF is unchanged.`,
    };
  }
  return {
    filename: revisedName(document.name, corrections.length ? ".corrected" : ""),
    mimeType: document.type === "html" ? "text/html" : "text/plain",
    content: document.source ?? "",
    description: corrections.length
      ? `Corrected copy of ${document.name} with ${corrections.length} approved change${corrections.length === 1 ? "" : "s"}. The uploaded file is unchanged.`
      : `${document.name} as uploaded: no corrections have been applied.`,
  };
}

/** A human-readable list of every correction applied to a document, for review or hand-off. */
export function exportCorrections(document: PreflightDocument): ExportedFile {
  const corrections = document.corrections ?? [];
  const where = (page: number) => (document.type === "pdf" ? `Page ${page}` : (document.pages.find((entry) => entry.number === page)?.label ?? `Section ${page}`));
  const lines = [
    `Corrections for ${document.name}`,
    document.type === "pdf" ? "The original PDF has not been changed. Make these changes in its source file." : "These changes have been applied to the corrected copy. The uploaded file is unchanged.",
    "",
    ...corrections.flatMap((entry, index) => [`${index + 1}. ${where(entry.page)}`, `   Replace: ${squash(entry.before)}`, `   With:    ${squash(entry.after)}`, ""]),
  ];
  if (!corrections.length) lines.push("No corrections have been applied.");
  return {
    filename: revisedName(document.name, ".corrections", ".txt"),
    mimeType: "text/plain",
    content: lines.join("\n"),
    description: `List of ${corrections.length} correction${corrections.length === 1 ? "" : "s"} for ${document.name}.`,
  };
}
