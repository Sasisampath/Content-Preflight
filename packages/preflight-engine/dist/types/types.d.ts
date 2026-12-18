/**
 * Shared integration contract for the Content Preflight engine.
 *
 * Everything here is plain JSON-serialisable data: documents, facts, findings
 * and results can be stored, cloned or sent between workers as they are.
 */
/** The five statuses used by findings, document statuses and answers. */
export type Status = "verified" | "conflict" | "outdated" | "historical" | "insufficient_evidence";
export declare const STATUSES: readonly Status[];
export type DocumentType = "pdf" | "html" | "text" | "unsupported";
export type ClaimCategory = "pricing" | "date" | "time" | "feature" | "limit" | "support";
/** Extra context attached to a span of page text, e.g. a table column header. */
export interface PageAnnotation {
    start: number;
    end: number;
    context: string;
}
export interface Page {
    /** PDF page number, or the 1-based section number for HTML and text. */
    number: number;
    /** Section heading path for HTML and text ("Pricing > Growth"); null for PDF pages. */
    label: string | null;
    /** Exact extracted text. Excerpts are always substrings of this. */
    text: string;
    /** True when a PDF page has no text layer and would need OCR. */
    ocrRequired?: boolean;
    annotations?: PageAnnotation[];
}
export interface VersionInfo {
    /** Version label as written in the document, e.g. "4.2". */
    label: string | null;
    /** ISO date the document says it was published, updated or revised. */
    date: string | null;
    /** ISO date the document says its content takes effect. */
    effectiveDate: string | null;
    /** True when the document describes itself as archived or historical. */
    archived: boolean;
    /** Where each value came from, for display. */
    sources: string[];
}
export interface DocumentWarning {
    type: "embedded_instructions" | "ocr_required" | "partial_text" | "unsupported_type" | "parse_error";
    message: string;
    page?: number;
    excerpt?: string;
}
export interface IngestionReport {
    status: "ok" | "partial" | "ocr_required" | "unsupported" | "error";
    message: string;
}
export interface AppliedCorrection {
    findingId: string;
    factId: string | null;
    page: number;
    before: string;
    after: string;
    appliedAt: string;
}
export interface PreflightDocument {
    /** Stable: derived from the file name and its content. Kept across revisions. */
    id: string;
    name: string;
    type: DocumentType;
    pages: Page[];
    /** Human-readable version summary, e.g. "v4.2 · effective 2026-10-01". Null when none was found. */
    version: string | null;
    versionInfo: VersionInfo;
    ingestion: IngestionReport;
    warnings: DocumentWarning[];
    /** Original markup or text for HTML and text documents. Absent for PDFs. */
    source?: string;
    /** 0 for the uploaded file; +1 for every approved correction. */
    revision: number;
    /** Snapshot of the uploaded document. Present once a correction has been applied. */
    original?: {
        pages: Page[];
        source?: string;
        version: string | null;
    };
    /** Corrections applied to this working copy, oldest first. */
    corrections?: AppliedCorrection[];
}
export interface FactScope {
    product?: string;
    plan?: string;
    /** How the customer is billed. */
    billingPeriod?: "monthly" | "annual";
    /** The period the amount is quoted for. */
    per?: "month" | "year";
    perUnit?: string;
    currency?: string;
    severity?: "critical" | "standard";
    /** Clock-time facts only: the day the time applies to (ISO date), when the source states one. */
    date?: string;
    /** Clock-time facts only: the time zone as written and normalised ("IST", "ET", "UTC+1"), when the source states one. */
    timeZone?: string;
}
export interface Evidence {
    documentId: string;
    page: number;
    excerpt: string;
}
export interface ApprovedFact {
    /** Stable: derived from category, subject, key and scope. Editing the value keeps the id. */
    id: string;
    category: ClaimCategory;
    /** Product name, or the event or deadline a date belongs to. */
    subject: string;
    /** Display name of what is stated: "Price", "Users included", "Single sign-on (SSO)". */
    attribute: string;
    /** Machine key: "price", "limit:user", "feature:single sign-on", "support:first_response", "date:deadline". */
    key: string;
    /**
     * Normalised value. Number for prices, limits and durations (Infinity is
     * written as the string "unlimited"); ISO date or "start/end" for dates;
     * boolean for feature availability.
     */
    value: number | string | boolean;
    /** "USD", "user", "GB", "business_hour", "date" … or null. */
    unit: string | null;
    scope: FactScope;
    effectiveDate: string | null;
    effectiveUntil: string | null;
    /** Other names for the subject or feature. */
    aliases?: string[];
    /** The excerpt the fact was drafted from. Null for facts typed in by a reviewer. */
    evidence: Evidence | null;
}
export interface Finding {
    /** Stable while the document text and the fact it refers to are unchanged. */
    id: string;
    documentId: string;
    /** The approved fact this claim was compared with; null when none applies. */
    factId: string | null;
    status: Status;
    /** PDF page number, or section number for HTML and text. */
    page: number;
    /** Exact text from the document. */
    excerpt: string;
    /** Exact text from the approved source, or null when the fact has no supporting excerpt. */
    approvedExcerpt: string | null;
    /** Plain-language explanation of the status. */
    reason: string;
    /** The excerpt with the smallest change that makes it match the approved fact; null when no change is proposed. */
    proposedCorrection: string | null;
    category: ClaimCategory;
    /** Section heading for HTML and text, "Page N" for PDFs. */
    location: string;
    /** Character offsets of the excerpt within the page text. */
    span: {
        start: number;
        end: number;
    };
    /** The stated value exactly as written, e.g. "$45". */
    claimValue: string;
    /** The approved value, formatted for display. */
    approvedValue: string | null;
    /** How the scope of the claim was established. */
    scope: {
        product: string | null;
        plan: string | null;
        details: string[];
    };
    /** Always "deterministic": findings come from rules, not from a model. */
    method: "deterministic";
}
export interface DocumentStatus {
    documentId: string;
    /** The most serious status among the document's findings. */
    status: Status;
    reason: string;
    ingestion: IngestionReport["status"];
    counts: Record<Status, number>;
    claimsChecked: number;
}
export interface ScanSummary {
    documentsScanned: number;
    claimsChecked: number;
    factsChecked: number;
    counts: Record<Status, number>;
    /** Documents with at least one conflict or outdated finding. */
    affectedDocumentIds: string[];
    /** Approved facts that no scanned document mentions. */
    factsWithoutEvidence: string[];
    asOf: string;
    durationMs: number;
    engine: {
        mode: "deterministic";
        semanticMatching: false;
        version: string;
    };
}
export interface ScanResult {
    findings: Finding[];
    documentStatuses: DocumentStatus[];
    summary: ScanSummary;
}
export interface ScanProgress {
    phase: "extracting" | "comparing" | "done";
    documentId: string | null;
    documentName: string | null;
    completed: number;
    total: number;
}
export interface Citation {
    documentId: string;
    documentName: string;
    page: number;
    excerpt: string;
    /** "approved" for the approved source, "supporting" for agreeing documents, "conflicting" otherwise. */
    role: "approved" | "supporting" | "conflicting";
    /** True when the excerpt comes from a corrected working copy, not from the file as uploaded. */
    workingCopy: boolean;
}
export interface VerificationResult {
    status: Status;
    /** Null when the engine abstains. */
    answer: string | null;
    citations: Citation[];
    reason: string;
    /** How the question was understood; null when it is outside the supported question types. */
    interpretation: {
        category: ClaimCategory;
        subject: string | null;
        plan: string | null;
        detail: string;
    } | null;
    method: "rule_based";
}
export interface DemoWorkspace {
    documents: PreflightDocument[];
    approvedFacts: ApprovedFact[];
    suggestedQuestion: string;
    /** Id of the document the approved facts were drafted from. */
    authoritativeDocumentId: string;
    /** More questions that exercise each verification outcome. */
    sampleQuestions: string[];
}
export interface ScanInput {
    documents: PreflightDocument[];
    approvedFacts: ApprovedFact[];
    /** ISO date used to decide what is current. Defaults to today. */
    asOf?: string;
}
export interface ApplyFixInput {
    documents: PreflightDocument[];
    finding: Finding;
    /** The text that should replace finding.excerpt. Usually finding.proposedCorrection, possibly edited. */
    replacementText: string;
}
export interface VerifyAnswerInput {
    question: string;
    documents: PreflightDocument[];
    approvedFacts: ApprovedFact[];
    asOf?: string;
}
/** Anything with a name and bytes or text: a browser File, or a plain object in Node. */
export type IngestFile = File | {
    name: string;
    type?: string;
    data: ArrayBuffer | Uint8Array | string;
};
export interface IngestOptions {
    /** URL of the PDF.js worker script. Needed in browsers unless you use the prebuilt bundle. */
    pdfWorkerSrc?: string;
}
export type PreflightErrorCode = "document_not_found" | "excerpt_not_found" | "excerpt_ambiguous" | "unsafe_edit" | "nothing_to_change" | "unsupported_document";
export declare class PreflightError extends Error {
    readonly code: PreflightErrorCode;
    constructor(code: PreflightErrorCode, message: string);
}
