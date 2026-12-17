import type { ApprovedFact, PreflightDocument } from "./types";
/** Stable fact id: what the fact is about, never what its value is. */
export declare function factId(fact: Pick<ApprovedFact, "category" | "subject" | "key" | "scope" | "effectiveUntil">): string;
/** Fill in the id of a fact a reviewer typed in, and return it ready to use. */
export declare function createFact(input: Omit<ApprovedFact, "id" | "evidence" | "effectiveDate" | "effectiveUntil"> & Partial<Pick<ApprovedFact, "id" | "evidence" | "effectiveDate" | "effectiveUntil">>): ApprovedFact;
/**
 * Draft approved facts from the document a reviewer has designated as
 * authoritative. Every draft carries the exact excerpt it came from, and is
 * meant to be reviewed and edited before it is used. Claims whose scope the
 * document does not make clear are left out rather than guessed.
 */
export declare function extractApprovedFacts(document: PreflightDocument, options?: {
    product?: string;
    asOf?: string;
}): ApprovedFact[];
/**
 * Does the fact's evidence excerpt still state the fact's value? It stops
 * doing so when a reviewer edits the value, and the excerpt must then no
 * longer be shown as support for it.
 */
export declare function evidenceSupports(fact: ApprovedFact): boolean;
