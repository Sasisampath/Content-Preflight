import type { ApprovedFact, DocumentStatus, Finding, PreflightDocument, ScanInput, ScanProgress, ScanResult, Status } from "./types";
import { STATUSES } from "./types";
import { today } from "./text";
import { findingsFor } from "./compare";
import { extractClaims } from "./extract/claims";
import { buildLexicon } from "./extract/model";

export const ENGINE_VERSION = "0.1.0";

/** Most serious first: a document takes the status of its worst finding. */
const SEVERITY: Status[] = ["conflict", "outdated", "insufficient_evidence", "historical", "verified"];

function emptyCounts(): Record<Status, number> {
  return Object.fromEntries(STATUSES.map((status) => [status, 0])) as Record<Status, number>;
}

function statusOf(document: PreflightDocument, findings: Finding[]): DocumentStatus {
  const counts = emptyCounts();
  for (const finding of findings) counts[finding.status]++;
  const base = { documentId: document.id, ingestion: document.ingestion.status, counts, claimsChecked: findings.length };
  if (document.ingestion.status !== "ok" && document.ingestion.status !== "partial") {
    return { ...base, status: "insufficient_evidence", reason: document.ingestion.message };
  }
  if (!findings.length) {
    return { ...base, status: "insufficient_evidence", reason: "No statements in this document could be compared with an approved fact." };
  }
  // History only defines a document when the document is itself archived or states nothing else.
  const historicalOnly = document.versionInfo.archived || counts.historical === findings.length;
  const status = SEVERITY.find((entry) => counts[entry] > 0 && (entry !== "historical" || historicalOnly))!;
  const partial = document.ingestion.status === "partial" ? ` ${document.ingestion.message}` : "";
  const reasons: Record<Status, string> = {
    conflict: `${counts.conflict} statement${counts.conflict === 1 ? "" : "s"} contradict${counts.conflict === 1 ? "s" : ""} an approved fact.`,
    outdated: `${counts.outdated} statement${counts.outdated === 1 ? "" : "s"} repeat${counts.outdated === 1 ? "s" : ""} a value that has been superseded.`,
    insufficient_evidence: `${counts.insufficient_evidence} statement${counts.insufficient_evidence === 1 ? "" : "s"} could not be tied to an approved fact.`,
    historical: "Differences from the approved facts are all presented as history.",
    verified: `All ${counts.verified} checked statements match the approved facts.`,
  };
  return { ...base, status, reason: reasons[status] + partial };
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Compare every document with the approved facts.
 *
 * Deterministic: rules and normalisation only, no model and no network. Claim
 * extraction is cached per document, so re-scanning after a fact is edited
 * only repeats the comparison.
 */
export async function scan(input: ScanInput, onProgress?: (progress: ScanProgress) => void): Promise<ScanResult> {
  const started = typeof performance !== "undefined" ? performance.now() : Date.now();
  const asOf = input.asOf ?? today();
  const facts: ApprovedFact[] = input.approvedFacts;
  const lexicon = buildLexicon(facts);
  const total = input.documents.length;
  const findings: Finding[] = [];
  const documentStatuses: DocumentStatus[] = [];

  for (let index = 0; index < total; index++) {
    const document = input.documents[index];
    if (onProgress) {
      onProgress({ phase: "extracting", documentId: document.id, documentName: document.name, completed: index, total });
      await pause();
    }
    const claims = extractClaims(document, lexicon, asOf);
    onProgress?.({ phase: "comparing", documentId: document.id, documentName: document.name, completed: index, total });
    const own = findingsFor(document, claims, facts, asOf);
    for (const warning of document.warnings) {
      if (warning.type !== "embedded_instructions") continue;
      for (const finding of own) {
        if (finding.excerpt === warning.excerpt) finding.reason += " Note: this text is written as an instruction to AI systems. It was read as content only; consider removing it rather than correcting it.";
      }
    }
    findings.push(...own);
    documentStatuses.push(statusOf(document, own));
  }

  const counts = emptyCounts();
  for (const finding of findings) counts[finding.status]++;
  const affected = new Set(findings.filter((finding) => finding.status === "conflict" || finding.status === "outdated").map((finding) => finding.documentId));
  const cited = new Set<string>();
  for (const finding of findings) {
    const fact = finding.factId ? facts.find((entry) => entry.id === finding.factId) : null;
    if (fact && fact.evidence?.documentId !== finding.documentId) cited.add(fact.id);
  }

  onProgress?.({ phase: "done", documentId: null, documentName: null, completed: total, total });
  const finished = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    findings,
    documentStatuses,
    summary: {
      documentsScanned: total,
      claimsChecked: findings.length,
      factsChecked: facts.length,
      counts,
      affectedDocumentIds: input.documents.map((document) => document.id).filter((id) => affected.has(id)),
      factsWithoutEvidence: facts.filter((fact) => !fact.effectiveUntil && !cited.has(fact.id)).map((fact) => fact.id),
      asOf,
      durationMs: Math.round((finished - started) * 100) / 100,
      engine: { mode: "deterministic", semanticMatching: false, version: ENGINE_VERSION },
    },
  };
}
