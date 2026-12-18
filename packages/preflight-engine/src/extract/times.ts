import { findDates, findTimes, formatTime, tokens, type TimeMention } from "../text";
import { cueOf, discoverEvent, eventsFor } from "./dates";
import type { Claim, EventEntry, Lexicon, ScopeContext, Statement } from "./model";

/**
 * Clock times of events: "Doors 9:30 AM", "starts at 10 AM", "10 AM – 4 PM".
 *
 * A time is only reported when it can be tied to one approved event and to
 * one kind of time (start, end or doors). Agenda items, opening hours and
 * anything else with a clock time in it are left alone.
 */

export type TimeKind = "start" | "end" | "doors";

const DOORS = /\b(?:doors?|gates?)\b/gi;
// Times of something inside or around the event, not of the event itself.
const OTHER =
  /\b(?:registration|check-?in|breakfast|lunch|dinner|coffee|networking|reception|keynotes?|workshops?|sessions?|panels?|after-?party|parking|shuttles?|box office|last (?:entry|admission|orders)|deadline|submissions?|support|office hours?|opening hours|phone lines?|replay|rehearsals?|sound ?check|by)\b/gi;
const END = /\b(?:ends?|ending|finish(?:es)?|clos(?:es?|ing)|wraps?(?: up)?|concludes?|until|till|over by)\b/g;
const START = /\b(?:starts?|starting|begins?|beginning|kicks? off|kick-?off|commences?|opens?|curtain(?: up)?|showtime)\b/g;
const WEAK_START = /(?:\bfrom|\bat|@)\s*$/i;
// A time that is being replaced, or belongs to another year's edition, is not the current time.
const NOT_CURRENT = /\b(?:last year|last (?:winter|summer|spring|autumn|fall|season|time|month)|started at|began at|kicked off at|ended at|finished at|was held|took place|previous (?:year|edition)|earlier edition|used to|originally|was scheduled|rescheduled from|moved from|changed from|pushed (?:back )?from|brought forward from|instead of|no longer|not at|postponed|cancell?ed)\b/i;

const GENERIC = new Set(
  "the a an our your this that join us come on at in from to and for with by doors door gates gate show event events starts start begins ends end opens open time times date day main grand hall room stage ballroom auditorium centre center theatre theater floor level building venue arena pavilion campus free entry admission tickets ticket live new official now note please reminder update schedule programme program agenda monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec am pm".split(
    " ",
  ),
);

const YEAR = /^(?:19|20)\d{2}$/;

/** Role words are matched in lower case only, so that names ("Open House") are not read as verbs; a segment's first word may be capitalised. */
function has(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(text.replace(/^(\W*)([A-Z])(?=[a-z])/, (_all, lead: string, letter: string) => lead + letter.toLowerCase()));
}

/** Words such as "keynote" or "session" mark an agenda item, unless they are part of the approved event's own name. */
function isOther(segment: string, event: EventEntry | null): boolean {
  OTHER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OTHER.exec(segment))) {
    if (!event || !tokens(match[0]).every((token) => event.tokens.includes(token))) return true;
  }
  return false;
}

function kindOf(segment: string, time: TimeMention, unlabelledAllowed: boolean, event: EventEntry | null, draft: boolean): { kind: TimeKind; note: string } | null {
  if (!draft && isOther(segment, event)) return null;
  if (has(DOORS, segment)) return { kind: "doors", note: "labelled as the doors-open time" };
  if (time.rangeEnd) return { kind: "end", note: "the second time of a range, taken as the end time" };
  if (has(END, segment)) return { kind: "end", note: "labelled as the end time" };
  if (has(START, segment) || WEAK_START.test(segment)) return { kind: "start", note: "labelled as the start time" };
  return unlabelledAllowed ? { kind: "start", note: "no label next to the time: taken as the start time" } : null;
}

/** Which approved event a statement's times belong to: the statement itself first, then its surroundings. */
function eventFor(statement: Statement, bare: string, firstTimeAt: number, events: EventEntry[], shortText: string): { event: EventEntry; note: string } | null {
  const own = new Set(tokens(bare));
  const rivalYear = (event: EventEntry) => [...own].some((token) => YEAR.test(token) && !event.tokens.includes(token));
  const layers: Array<[string, string]> = [
    [bare, "named in the statement"],
    [statement.prior, "named earlier in the same paragraph"],
    [statement.subheading, "named in the sub-heading above"],
    [statement.heading, "named in the section heading"],
    // A short page (a poster, an invitation) is about one event throughout.
    [shortText, "the only approved event named on this page"],
  ];
  const direct = eventsFor(events, own, new Set(), bare);
  if (direct.length === 1) return { event: direct[0], note: `about “${direct[0].subject}” (named in the statement)` };
  if (direct.length > 1) return null;
  const seen = new Set<string>();
  for (let index = 0; index < layers.length; index++) {
    for (const token of tokens(layers[index][0])) seen.add(token);
    const matching = events.filter((event) => event.tokens.length > 0 && !rivalYear(event) && event.tokens.every((token) => seen.has(token)));
    if (!matching.length) continue;
    const most = Math.max(...matching.map((event) => event.tokens.length));
    const best = matching.filter((event) => event.tokens.length === most);
    if (best.length !== 1) return null;
    if (index > 0) {
      // The event comes from the surroundings. If the statement names something
      // else in front of the time ("Riverside Jazz Night starts at 7 PM"), it is not about this event.
      const lead = bare.slice(0, firstTimeAt);
      const foreign = (lead.match(/\b[A-Z][A-Za-z]{2,}\b/g) ?? []).filter((word) => !GENERIC.has(word.toLowerCase()) && !tokens(word).every((token) => best[0].tokens.includes(token)));
      if (foreign.length) return null;
    }
    return { event: best[0], note: `about “${best[0].subject}” (${layers[index][1]})` };
  }
  return null;
}

const GENERIC_SUBJECT = new Set("door gate event conference festival summit show programme program day main it they this evening morning night".split(" "));

export interface TimeCarry {
  event: EventEntry | null;
  date: string | null;
}

export function extractTimes(context: ScopeContext, lexicon: Lexicon, carry: TimeCarry): Claim[] {
  const { statement } = context;
  const text = statement.text;
  const times = findTimes(text);
  if (!times.length || /\?\s*$/.test(text) || NOT_CURRENT.test(text)) return [];

  const dates = findDates(text);
  let bare = text;
  for (const span of [...times, ...dates]) bare = bare.slice(0, span.start) + " ".repeat(span.end - span.start) + bare.slice(span.end);

  let event: EventEntry | null = null;
  let eventNote = "";
  if (lexicon.draft) {
    const dateCue = cueOf(bare);
    START.lastIndex = END.lastIndex = DOORS.lastIndex = 0;
    const timeCue = [START.exec(bare), END.exec(bare), /\b(?:doors?|gates?)\b/.exec(bare), /\b(?:from|at)\b/.exec(bare)].filter(Boolean).map((match) => match!.index);
    const cueAt = Math.min(times[0].start, ...timeCue, ...(dateCue ? [dateCue.index] : []));
    const found = discoverEvent(bare, cueAt, "time");
    const own = found ? found.tokens.filter((token) => !GENERIC_SUBJECT.has(token)) : [];
    if (found && own.length && !(carry.event && own.every((token) => carry.event!.tokens.includes(token)))) event = found;
    else event = carry.event;
    if (!event) return [];
    if (event !== carry.event) carry.date = null;
    eventNote = `about “${event.subject}”`;
  } else {
    const matched = eventFor(statement, bare, times[0].start, lexicon.timeEvents, context.shortText);
    if (!matched) return [];
    event = matched.event;
    eventNote = matched.note;
  }

  // What each time is: start, end or doors. Unlabelled times are only taken
  // as the start when there is exactly one of them.
  const unlabelled = times.filter((time, index) => {
    const segment = bare.slice(index ? times[index - 1].end : 0, time.start);
    return !time.rangeEnd && !(!lexicon.draft && isOther(segment, event)) && !has(DOORS, segment) && !has(END, segment) && !has(START, segment) && !WEAK_START.test(segment);
  });
  const kinds = times.map((time, index) => kindOf(bare.slice(index ? times[index - 1].end : 0, time.start), time, unlabelled.length === 1, event, lexicon.draft));
  // "10 AM – 4 PM" after an agenda item: the end belongs to the same thing as the start.
  times.forEach((time, index) => {
    if (time.rangeEnd && index > 0 && kinds[index - 1] === null) kinds[index] = null;
    if (time.rangeEnd && index > 0 && kinds[index - 1]?.kind === "doors") kinds[index] = null;
  });
  if (kinds.every((kind) => kind === null)) return [];
  if (lexicon.draft) carry.event = event;

  // The day the time applies to: one date in the statement, else one earlier in the paragraph,
  // else the only date on a short page.
  const single = (found: ReturnType<typeof findDates>) => {
    const values = [...new Set(found.filter((date) => !date.value.includes("/")).map((date) => date.value))];
    return found.length > 0 && values.length === 1 && found.every((date) => !date.value.includes("/")) ? values[0] : null;
  };
  let day = single(dates);
  let dayNote = day ? "date stated in the statement" : "";
  if (!day && !dates.length) {
    day = single(findDates(statement.prior));
    if (day) dayNote = "date stated earlier in the paragraph";
    else if (lexicon.draft && carry.date) {
      day = carry.date;
      dayNote = "date stated earlier for this event";
    } else if (!lexicon.draft && context.shortText) {
      day = single(findDates(context.shortText.replace(/\s/g, " ")));
      if (day) dayNote = "the only date on this page";
    }
  }
  if (lexicon.draft && day) carry.date = day;
  const statementZones = [...new Set(times.map((time) => time.zone).filter(Boolean))];

  const claims: Claim[] = [];
  times.forEach((time, index) => {
    const kind = kinds[index];
    if (!kind) return;
    const zone = time.zone ?? (statementZones.length === 1 ? statementZones[0] : null);
    const label = kind.kind === "doors" ? "doors-open time" : `${kind.kind} time`;
    claims.push({
      category: "time",
      key: `time:${kind.kind}`,
      subject: event!.subject,
      attribute: `${event!.subject} ${label}`,
      value: time.value,
      unit: "time",
      valueText: time.text,
      valueSpan: { start: statement.start + time.start, end: statement.start + time.end },
      rewrite: (fact) => (typeof fact.value === "string" ? formatTime(fact.value, time.style) : null),
      page: statement.page.number,
      statement: { start: statement.start, end: statement.end },
      scope: { product: null, plan: null, ...(day ? { date: day } : {}), ...(zone ? { timeZone: zone } : {}) },
      otherProduct: false,
      unknownPlan: false,
      scopeNotes: [eventNote, kind.note, ...(dayNote ? [dayNote] : []), ...(zone ? [`time zone ${zone} stated`] : []), ...(time.alt ? ["written without am or pm"] : [])],
      temporal: "current",
      temporalNote: null,
      startingFrom: false,
      implied: false,
      factIds: [],
      aliases: time.alt ? [time.alt] : [],
    });
  });
  return claims;
}
