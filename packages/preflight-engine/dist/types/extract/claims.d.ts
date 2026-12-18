import type { PreflightDocument } from "../types";
import type { Claim, Lexicon } from "./model";
/**
 * Extract every checkable claim from a document. Pure and deterministic:
 * the same document and lexicon always give the same claims, so results are
 * cached per document object.
 */
export declare function extractClaims(document: PreflightDocument, lexicon: Lexicon, asOf: string): Claim[];
/**
 * A lexicon for drafting facts from an authoritative document: plan names are
 * read from "X plan" wording and the product from the document's title.
 */
export declare function draftLexicon(document: PreflightDocument, productHint?: string): Lexicon;
