import type { Claim, EventEntry, Lexicon, ScopeContext } from "./model";
export declare function cueOf(text: string): {
    cue: string;
    index: number;
} | null;
/**
 * The approved events a sentence is about. An exact name comes first. Failing
 * that, a shortened name is accepted when it points to one event only: most
 * of the name's words ("the Customer Summit" for "Routelark Customer Summit"),
 * or its last word after "the" ("the Forum").
 */
export declare function eventsFor(events: EventEntry[], own: Set<string>, context: Set<string>, text: string): EventEntry[];
/** In draft mode, name the event from the words before the cue: "Legacy API v1 will be retired on …". */
export declare function discoverEvent(text: string, cueIndex: number, cue: string): EventEntry | null;
export declare function extractDates(context: ScopeContext, lexicon: Lexicon): Claim[];
