import { findDates, formatDate, tokens, type DateMention } from "../text";
import type { Claim, EventEntry, Lexicon, ScopeContext } from "./model";

/** What kind of date a sentence states, from its wording. */
const CUES: Array<[string, RegExp]> = [
  ["retire", /\b(?:retir\w+|sunset\w*|end[- ]of[- ]life|discontinu\w+|deprecat\w+|shut(?:s|ting)? down|switch(?:ed|es|ing)? off|turned off|phased out|removed)\b/i],
  ["mandate", /\b(?:mandatory|compulsory|required|obligatory)\b/i],
  ["deadline", /\b(?:deadline|clos(?:e|es|ed|ing)|due|must be \w+ by|renew(?:ed)? by|no later than|last day|ends?|ended|expir\w+)\b/i],
  ["open", /\b(?:opens?|opened|opening)\b/i],
  ["launch", /\b(?:launch\w*|releas\w+|generally available|ships?|rolls? out)\b/i],
  ["event", /\b(?:takes? place|took place|taking place|is held|will be held|was held|runs?|happens?|returns?|hosted|join us)\b/i],
  ["effective", /\b(?:effective|takes? effect|appl(?:y|ies) from)\b/i],
];

export function cueOf(text: string): { cue: string; index: number } | null {
  let best: { cue: string; index: number } | null = null;
  for (const [cue, pattern] of CUES) {
    const global = new RegExp(pattern.source, "gi");
    let match: RegExpExecArray | null;
    while ((match = global.exec(text))) {
      // A capitalised word inside a sentence is part of a name ("Winter Open House"), not a verb.
      if (match.index > 0 && /[A-Z]/.test(match[0][0])) continue;
      if (!best || match.index < best.index) best = { cue, index: match.index };
      break;
    }
  }
  return best;
}

function withoutDates(text: string, dates: DateMention[]): string {
  let out = text;
  for (const date of [...dates].reverse()) out = out.slice(0, date.start) + " ".repeat(date.end - date.start) + out.slice(date.end);
  return out;
}

const YEAR = /^(?:19|20)\d{2}$/;
const GENERIC_SUBJECT = new Set("door gate event confe festi show progr day main it they this eveni morni night all time".split(" "));

const distinctive = (event: EventEntry) => event.tokens.filter((token) => !YEAR.test(token));
const namesOtherYear = (event: EventEntry, own: Set<string>) => {
  const years = event.tokens.filter((token) => YEAR.test(token));
  return years.length > 0 && [...own].some((token) => YEAR.test(token) && !years.includes(token));
};

/** Does a sentence (with its context) talk about this event or deadline? */
function matchesEvent(event: EventEntry, own: Set<string>, context: Set<string>): boolean {
  if (!event.tokens.length) return false;
  if (event.tokens.every((token) => own.has(token))) return true;
  // Part of the name may come from the heading or paragraph, but the sentence
  // must name something of its own, and must not name a different year.
  if (!event.tokens.some((token) => own.has(token) && !/^\d/.test(token))) return false;
  if (namesOtherYear(event, own)) return false;
  return event.tokens.every((token) => own.has(token) || context.has(token));
}

/**
 * The approved events a sentence is about. An exact name comes first. Failing
 * that, a shortened name is accepted when it points to one event only: most
 * of the name's words ("the Customer Summit" for "Routelark Customer Summit"),
 * or its last word after "the" ("the Forum").
 */
export function eventsFor(events: EventEntry[], own: Set<string>, context: Set<string>, text: string): EventEntry[] {
  const exact = events.filter((event) => matchesEvent(event, own, context));
  if (exact.length) return exact;
  const eligible = events.filter((event) => distinctive(event).length > 0 && !namesOtherYear(event, own));
  const shared = (event: EventEntry) => distinctive(event).filter((token) => own.has(token)).length;
  const partial = eligible.filter((event) => shared(event) >= 2 && shared(event) / distinctive(event).length >= 0.6);
  if (partial.length) {
    const most = Math.max(...partial.map(shared));
    return partial.filter((event) => shared(event) === most);
  }
  const lower = ` ${text.toLowerCase()} `;
  const short = eligible.filter((event) => {
    const last = event.subject.trim().split(/\s+/).filter((word) => !YEAR.test(word)).pop()?.toLowerCase();
    return !!last && last.length > 3 && new RegExp(`\\b(?:the|this year's|our|your)\\s+${last.replace(/[^a-z0-9]/g, "")}\\b`).test(lower);
  });
  // Callers narrow this further (by the kind of date, or by requiring exactly one event).
  return short;
}

/** In draft mode, name the event from the words before the cue: "Legacy API v1 will be retired on …". */
export function discoverEvent(text: string, cueIndex: number, cue: string): EventEntry | null {
  let subject = text.slice(0, cueIndex).trim();
  // "The deadline to submit spring planting plans is …": the subject follows the cue.
  const after = /^deadline (?:to|for) (.+?) (?:is|was|falls on|will be)\b/i.exec(text.slice(cueIndex));
  if (after && subject.split(/\s+/).filter(Boolean).length <= 1) subject = after[1];
  subject = subject.replace(/^(?:on|in|at|by)\b/i, "").replace(/^[\s,]+/, "");
  subject = subject.replace(/\b(?:will be|will|is being|is|are being|are|was|were|must be|has been|to be|becomes?|gets?)$/i, "").trim();
  subject = subject.replace(/^(?:the|our|your)\s+/i, "").replace(/[,:;–-]+$/, "").trim();
  const words = subject.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 9 || /[·|:]/.test(subject)) return null;
  const subjectTokens = tokens(subject);
  if (!subjectTokens.some((token) => !/^\d/.test(token))) return null;
  // "doors", "it", "the event" name nothing: the caller falls back to the event it already knows.
  if (subjectTokens.every((token) => GENERIC_SUBJECT.has(token) || /^\d/.test(token))) return cue === "time" ? { factId: null, subject, tokens: [], cue } : null;
  return { factId: null, subject, tokens: subjectTokens, cue };
}

export function extractDates(context: ScopeContext, lexicon: Lexicon): Claim[] {
  const { statement } = context;
  const text = statement.text;
  // "Effective date: …", "Last updated: …" describe the document, not an event.
  const dates = findDates(text).filter((date) => !/\b(?:effective(?: date)?|updated|revised|published|modified|reviewed|version|date|issued)\s*(?:on\s*)?:?\s*$/i.test(text.slice(0, date.start)));
  if (!dates.length) return [];
  const bare = withoutDates(text, dates);
  const cue = cueOf(bare);

  let events: EventEntry[];
  if (lexicon.draft) {
    const discovered = cue ? discoverEvent(bare, cue.index, cue.cue) : null;
    events = discovered ? [discovered] : [];
  } else {
    const own = new Set(tokens(bare));
    const page = context.shortText;
    const shortPage = page.length > 0;
    // On a short page (a poster, an invitation) the event may only be named in the title.
    const surroundingText = `${statement.prior} ${statement.subheading} ${statement.heading} ${shortPage ? page : ""}`;
    const surrounding = new Set(tokens(surroundingText));
    let matching = eventsFor(lexicon.events, own, surrounding, bare);
    // Another year's edition, told in the past tense, is not the approved event.
    if (/\b(?:last year|last (?:winter|summer|spring|autumn|fall|season)|previous(?:ly)?|took place|was held|were held)\b/i.test(bare)) matching = matching.filter((event) => event.cue !== "event");
    // A line that is nothing but a date, on a short page that names exactly one approved event, is that event's date.
    if (!matching.length && shortPage && !tokens(bare.replace(/\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b/gi, " ")).length) {
      const pageTokens = new Set(tokens(page));
      const onPage = lexicon.events.filter((event) => event.cue === "event" && event.tokens.length > 0 && event.tokens.every((token) => pageTokens.has(token)));
      if (onPage.length === 1) matching = onPage;
    }
    // A sentence about "early-bird registration for X" is about the registration, not X itself.
    const opensEvent = cue?.cue === "open" && !matching.some((event) => event.cue === "open");
    const compatible = matching.filter((event) => !cue || event.cue === "date" || event.cue === cue.cue || (opensEvent && event.cue === "event"));
    const pool = compatible.length ? compatible : cue ? [] : matching;
    const most = Math.max(0, ...pool.map((event) => event.tokens.length));
    events = pool.filter((event) => event.tokens.length === most);
  }
  if (!events.length) return [];

  // The date that follows the cue, or the first one in the sentence.
  let date = dates.find((entry) => cue && entry.start >= cue.index) ?? dates[0];
  // "on 18 February 2027 and 19 February 2027": consecutive days are one range.
  const next = dates[dates.indexOf(date) + 1];
  if (next && !date.value.includes("/") && !next.value.includes("/") && /^\s*(?:and|&|,)\s*$/i.test(text.slice(date.end, next.start))) {
    const gap = (Date.parse(next.value) - Date.parse(date.value)) / 86400000;
    if (gap === 1) date = { ...date, end: next.end, text: text.slice(date.start, next.end), value: `${date.value}/${next.value}` };
  }
  const absolute = { start: statement.start + date.start, end: statement.start + date.end };
  return events.map<Claim>((event) => ({
    category: "date",
    key: `date:${event.cue}`,
    subject: event.subject,
    attribute: `${event.subject[0].toUpperCase()}${event.subject.slice(1)}`,
    value: date.value,
    unit: "date",
    valueText: date.text,
    valueSpan: absolute,
    rewrite: (fact) => (typeof fact.value === "string" ? formatDate(fact.value) : null),
    page: statement.page.number,
    statement: { start: statement.start, end: statement.end },
    scope: { product: null, plan: null },
    otherProduct: false,
    unknownPlan: false,
    scopeNotes: [`about “${event.subject}”`],
    temporal: "current",
    temporalNote: null,
    startingFrom: false,
    implied: false,
    factIds: event.factId ? [event.factId] : [],
    aliases: [],
  }));
}
