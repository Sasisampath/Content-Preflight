import type { Claim, EventEntry, Lexicon, ScopeContext } from "./model";
/**
 * Clock times of events: "Doors 9:30 AM", "starts at 10 AM", "10 AM – 4 PM".
 *
 * A time is only reported when it can be tied to one approved event and to
 * one kind of time (start, end or doors). Agenda items, opening hours and
 * anything else with a clock time in it are left alone.
 */
export type TimeKind = "start" | "end" | "doors";
export interface TimeCarry {
    event: EventEntry | null;
    date: string | null;
}
export declare function extractTimes(context: ScopeContext, lexicon: Lexicon, carry: TimeCarry): Claim[];
