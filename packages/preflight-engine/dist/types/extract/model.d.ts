import type { ApprovedFact, ClaimCategory, FactScope, Page } from "../types";
import { type Span } from "../text";
/** One factual statement found in a document, normalised for comparison. */
export interface Claim {
    category: ClaimCategory;
    /** "price", "limit:user", "feature:<name>", "support:first_response", "date:<cue>". */
    key: string;
    /** Feature or event name; null for prices, limits and support. */
    subject: string | null;
    attribute: string;
    value: number | string | boolean;
    unit: string | null;
    /** The value exactly as written, and where it is on the page. */
    valueText: string;
    valueSpan: Span;
    /** What to put in place of valueSpan to state a given approved value; null when no rewrite is offered. */
    rewrite: ((fact: ApprovedFact, all: ApprovedFact[]) => string | null) | null;
    page: number;
    statement: Span;
    scope: Omit<FactScope, "product" | "plan"> & {
        product: string | null;
        plan: string | null;
    };
    /** True when the statement names a product or plan that has no approved facts. */
    otherProduct: boolean;
    unknownPlan: boolean;
    scopeNotes: string[];
    temporal: "current" | "historical" | "future";
    temporalNote: string | null;
    /** ISO dates from wording such as "from 1 April" or "until 30 September". */
    from?: string;
    until?: string;
    /** "from $15": a lowest price, not the price of a particular plan. */
    startingFrom: boolean;
    /** Derived from wording such as "only on Enterprise" rather than stated outright. */
    implied: boolean;
    /** Approved facts whose subject this claim was matched to (dates and features). */
    factIds: string[];
    aliases: string[];
}
export interface Statement extends Span {
    page: Page;
    /** Whitespace-flattened statement text; offsets match the page text. */
    text: string;
    /** Flattened text of earlier sentences in the same block. */
    prior: string;
    subheading: string;
    heading: string;
}
export interface FeatureEntry {
    name: string;
    aliases: string[];
    key: string;
}
export interface EventEntry {
    factId: string | null;
    subject: string;
    tokens: string[];
    cue: string;
}
/** The names the extractors look for. Built from approved facts, or discovered when drafting facts. */
export interface Lexicon {
    products: string[];
    plans: string[];
    features: FeatureEntry[];
    events: EventEntry[];
    /** Events that have approved clock times, one entry per event. */
    timeEvents: EventEntry[];
    /** Kinds of plan limit named by the approved facts beyond the built-in ones ("vehicle", "guest pass"). */
    limitUnits: string[];
    /** Discover feature and event names from wording instead of matching known ones. */
    draft: boolean;
    signature: string;
}
export declare function featureKey(name: string): string;
/** "Single sign-on (SSO)" → ["Single sign-on (SSO)", "Single sign-on", "SSO"]. */
export declare function featureAliases(name: string): string[];
export declare function buildLexicon(facts: ApprovedFact[]): Lexicon;
export interface Mention extends Span {
    name: string;
    known: boolean;
}
/** Plan names in a piece of text: approved ones, plus any other "X plan" or "X tier". */
export declare function findPlans(text: string, lexicon: Lexicon): Mention[];
export declare function findProducts(text: string, lexicon: Lexicon): Mention[];
export interface ScopeContext {
    statement: Statement;
    lexicon: Lexicon;
    documentProduct: string | null;
    plans: Mention[];
    products: Mention[];
    /** The whole text around the statement when it is short enough to be about one thing (a poster, an invitation); otherwise empty. */
    shortText: string;
}
export declare const SHORT_TEXT = 700;
export declare function scopeContext(statement: Statement, lexicon: Lexicon, documentProduct: string | null, documentText?: string): ScopeContext;
/**
 * Which plan a value belongs to. Looks, in order, at the statement itself,
 * earlier sentences of the same paragraph, the nearest sub-heading and the
 * section heading. Returns null when none of them names exactly one plan.
 */
export declare function resolvePlan(context: ScopeContext, value: Span, previousValueEnd: number, nextValueStart: number, firstValueStart: number): {
    plan: Mention | null;
    note: string;
};
/** Which product a statement is about, using the same order of precedence as plans, then the document as a whole. */
export declare function resolveProduct(context: ScopeContext, value: Span): {
    product: Mention | null;
    note: string;
};
