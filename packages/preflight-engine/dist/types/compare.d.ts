import type { ApprovedFact, Finding, PreflightDocument } from "./types";
import type { Claim } from "./extract/model";
/** The approved value in words, for reasons and the UI. */
export declare function describeFact(fact: ApprovedFact): string;
/** Compare every claim in a document with the approved facts. */
export declare function findingsFor(document: PreflightDocument, claims: Claim[], facts: ApprovedFact[], asOf: string): Finding[];
