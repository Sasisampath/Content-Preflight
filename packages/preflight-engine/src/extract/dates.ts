import { findDates, formatDate, tokens, type DateMention } from "../text";
import type { Claim, EventEntry, Lexicon, ScopeContext } from "./model";

/** What kind of date a sentence states, from its wording. */
const CUES: Array<[string, RegExp]> = [
  ["retire", /\b(?:retir\w+|sunset\w*|end[- ]of[- ]life|discontinu\w+|deprecat\w+|shut down|switched off|removed)\b/i],
  ["deadline", /\b(?:deadline|clos(?:e|es|ed|ing)|due|must be \w+ by|renew(?:ed)? by|no later than|last day|ends?|ended|expir\w+)\b/i],
  ["open", /\b(?:opens?|opened|opening)\b/i],
  ["launch", /\b(?:launch\w*|releas\w+|generally available|ships?|rolls? out)\b/i],
  ["event", /\b(?:takes? place|took place|taking place|is held|will be held|was held|runs?|happens?|returns?|hosted|join us)\b/i],
  ["effective", /\b(?:effective|takes? effect|appl(?:y|ies) from)\b/i],
];

function cueOf(text: string): { cue: string; index: number } | null {
  let best: { cue: string; index: number } | null = null;
  for (const [cue, pattern] of CUES) {
    const match = pattern.exec(text);
    if (match && (!best || match.index < best.index)) best = { cue, index: match.index };
  }
  return best;
}

function withoutDates(text: string, dates: DateMention[]): string {
  let out = text;
  for (const date of [...dates].reverse()) out = out.slice(0, date.start) + " ".repeat(date.end - date.start) + out.slice(date.end);
  return out;
}

const YEAR = /^(?:19|20)\d{2}$/;

/** Does a sentence (with its context) talk about this event or deadline? */
function matchesEvent(event: EventEntry, own: Set<string>, context: Set<string>): boolean {
  if (!event.tokens.length) return false;
  if (event.tokens.every((token) => own.has(token))) return true;
  // Part of the name may come from the heading or paragraph, but the sentence
  // must name something of its own, and must not name a different year.
  if (!event.tokens.some((token) => own.has(token) && !/^\d/.test(token))) return false;
  const eventYears = event.tokens.filter((token) => YEAR.test(token));
  if ([...own].some((token) => YEAR.test(token) && !eventYears.includes(token))) return false;
  return event.tokens.every((token) => own.has(token) || context.has(token));
}

/** In draft mode, name the event from the words before the cue: "Legacy API v1 will be retired on …". */
function discoverEvent(text: string, cueIndex: number, cue: string): EventEntry | null {
  let subject = text.slice(0, cueIndex).trim();
  subject = subject.replace(/\b(?:will be|will|is|are|was|were|must be|has been|to be)$/i, "").trim();
  subject = subject.replace(/^(?:the|our|your)\s+/i, "").replace(/[,:;–-]+$/, "").trim();
  const words = subject.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 9 || /[·|:]/.test(subject)) return null;
  const subjectTokens = tokens(subject);
  if (!subjectTokens.some((token) => !/^\d/.test(token))) return null;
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
    const surrounding = new Set(tokens(`${statement.prior} ${statement.subheading} ${statement.heading}`));
    const matching = lexicon.events.filter((event) => matchesEvent(event, own, surrounding));
    // A sentence about "early-bird registration for X" is about the registration, not X itself.
    const compatible = matching.filter((event) => !cue || event.cue === "date" || event.cue === cue.cue);
    const pool = compatible.length ? compatible : cue ? [] : matching;
    const most = Math.max(0, ...pool.map((event) => event.tokens.length));
    events = pool.filter((event) => event.tokens.length === most);
  }
  if (!events.length) return [];

  // The date that follows the cue, or the first one in the sentence.
  const date = dates.find((entry) => cue && entry.start >= cue.index) ?? dates[0];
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
