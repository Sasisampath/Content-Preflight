/** Small text utilities shared by ingestion, extraction and comparison. */
/** cyrb53: a fast, well-distributed 53-bit string hash. Used only for stable ids. */
export declare function hash(input: string): string;
export declare function slug(input: string): string;
/** Collapse whitespace for comparing or displaying; never used to build excerpts. */
export declare function squash(input: string): string;
/**
 * Same length as the input, with every whitespace character turned into a
 * plain space. Extraction runs on this so offsets map 1:1 onto the page text.
 */
export declare function flatten(input: string): string;
/** Significant, stemmed, lower-cased tokens of a phrase. Numbers are kept whole. */
export declare function tokens(input: string): string[];
export declare function escapeRegExp(input: string): string;
/** A case-insensitive whole-phrase matcher that tolerates any whitespace between words. */
export declare function phraseRegExp(phrase: string, flags?: string): RegExp;
export interface Span {
    start: number;
    end: number;
}
/**
 * Split a block into sentences. Offsets are relative to the block.
 * A full stop only ends a sentence when it is followed by whitespace and an
 * upper-case letter, digit, quote or bracket, and is not part of an abbreviation
 * or a number ("$24.50", "v1.3").
 */
export declare function splitSentences(block: string): Span[];
export interface DateMention extends Span {
    text: string;
    /** ISO date, or "start/end" for a range. Year 0000 when the text gives no year. */
    value: string;
    hasYear: boolean;
}
/** Find written dates and date ranges. Purely numeric dates other than ISO are ignored as ambiguous. */
export declare function findDates(text: string): DateMention[];
/** "9 March 2027", or "9–11 March 2027" for a range. */
export declare function formatDate(value: string): string;
export declare function today(): string;
