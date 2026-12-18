/** Small text utilities shared by ingestion, extraction and comparison. */

/** cyrb53: a fast, well-distributed 53-bit string hash. Used only for stable ids. */
export function hash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function slug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Collapse whitespace for comparing or displaying; never used to build excerpts. */
export function squash(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

/**
 * Same length as the input, with every whitespace character turned into a
 * plain space. Extraction runs on this so offsets map 1:1 onto the page text.
 */
export function flatten(input: string): string {
  return input.replace(/\s/g, " ");
}

const STOPWORDS = new Set(
  "a an and are as at be been by for from has have in is it its of on or our that the their this to was were will with your you we".split(
    " ",
  ),
);

/** Crude stem: enough to equate renew/renewal/renewed and register/registration. */
function stem(word: string): string {
  if (/^\d/.test(word) || word.length <= 5) return word.replace(/s$/, "") || word;
  return word.slice(0, 5);
}

/** Significant, stemmed, lower-cased tokens of a phrase. Numbers are kept whole. */
export function tokens(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!raw || STOPWORDS.has(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A case-insensitive whole-phrase matcher that tolerates any whitespace between words. */
export function phraseRegExp(phrase: string, flags = "gi"): RegExp {
  const body = phrase.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, flags);
}

export interface Span {
  start: number;
  end: number;
}

const ABBREVIATIONS = {
  test: (text: string) =>
    /\b(?:e\.g|i\.e|etc|vs|approx|incl|excl|inc|ltd|mr|mrs|ms|dr)\.$/i.test(text) || /\b[A-Z]\.$/.test(text),
};

/**
 * Split a block into sentences. Offsets are relative to the block.
 * A full stop only ends a sentence when it is followed by whitespace and an
 * upper-case letter, digit, quote or bracket, and is not part of an abbreviation
 * or a number ("$24.50", "v1.3").
 */
export function splitSentences(block: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  const boundary = /[.!?]+["”’)\]]*(?=\s+["“‘(\[]?[A-Z0-9$€£])/g;
  let match: RegExpExecArray | null;
  while ((match = boundary.exec(block))) {
    const end = match.index + match[0].length;
    if (ABBREVIATIONS.test(block.slice(start, match.index + 1))) continue;
    push(spans, block, start, end);
    start = end;
  }
  push(spans, block, start, block.length);
  return spans;
}

function push(spans: Span[], text: string, start: number, end: number): void {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end > start) spans.push({ start, end });
}

// ── Dates ────────────────────────────────────────────────────────────────

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_PATTERN =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const DASH = "\\s?(?:-|–|—|to|through|until)\\s?";

function monthIndex(name: string): number {
  const key = name.toLowerCase().replace(".", "").slice(0, 3);
  return MONTHS.findIndex((month) => month.startsWith(key));
}

function iso(year: number, month: number, day: number): string | null {
  if (month < 0 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month) return null;
  return date.toISOString().slice(0, 10);
}

export interface DateMention extends Span {
  text: string;
  /** ISO date, or "start/end" for a range. Year 0000 when the text gives no year. */
  value: string;
  hasYear: boolean;
}

/** Find written dates and date ranges. Purely numeric dates other than ISO are ignored as ambiguous. */
export function findDates(text: string): DateMention[] {
  const found: DateMention[] = [];
  const add = (match: RegExpExecArray, start: string | null, end: string | null, hasYear: boolean) => {
    if (!start) return;
    const span = { start: match.index, end: match.index + match[0].length };
    if (found.some((other) => span.start < other.end && other.start < span.end)) return;
    found.push({ ...span, text: match[0], value: end ? `${start}/${end}` : start, hasYear });
  };
  const run = (pattern: string, handle: (match: RegExpExecArray) => void) => {
    const regex = new RegExp(pattern, "gi");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text))) handle(match);
  };

  // 9–11 March 2027
  run(`\\b${DAY}${DASH}${DAY}\\s+(${MONTH_PATTERN})\\s+(\\d{4})\\b`, (m) => {
    const month = monthIndex(m[3]);
    add(m, iso(+m[4], month, +m[1]), iso(+m[4], month, +m[2]), true);
  });
  // March 9–11, 2027
  run(`\\b(${MONTH_PATTERN})\\s+${DAY}${DASH}${DAY},?\\s+(\\d{4})\\b`, (m) => {
    const month = monthIndex(m[1]);
    add(m, iso(+m[4], month, +m[2]), iso(+m[4], month, +m[3]), true);
  });
  // 30 March – 2 April 2027
  run(`\\b${DAY}\\s+(${MONTH_PATTERN})${DASH}${DAY}\\s+(${MONTH_PATTERN})\\s+(\\d{4})\\b`, (m) => {
    add(m, iso(+m[5], monthIndex(m[2]), +m[1]), iso(+m[5], monthIndex(m[4]), +m[3]), true);
  });
  // 9 March 2027
  run(`\\b${DAY}\\s+(${MONTH_PATTERN}),?\\s+(\\d{4})\\b`, (m) => {
    add(m, iso(+m[3], monthIndex(m[2]), +m[1]), null, true);
  });
  // March 9, 2027
  run(`\\b(${MONTH_PATTERN})\\s+${DAY},?\\s+(\\d{4})\\b`, (m) => {
    add(m, iso(+m[3], monthIndex(m[1]), +m[2]), null, true);
  });
  // 2027-03-09
  run(`\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`, (m) => {
    add(m, iso(+m[1], +m[2] - 1, +m[3]), null, true);
  });
  // 9 March (no year)
  run(`\\b${DAY}\\s+(${MONTH_PATTERN})\\b(?!\\s+\\d{4})`, (m) => {
    const value = iso(2000, monthIndex(m[2]), +m[1]);
    add(m, value ? `0000${value.slice(4)}` : null, null, false);
  });
  return found.sort((a, b) => a.start - b.start);
}

/** "9 March 2027", or "9–11 March 2027" for a range. */
export function formatDate(value: string): string {
  const one = (isoDate: string) => {
    const [year, month, day] = isoDate.split("-").map(Number);
    const name = MONTHS[month - 1];
    const label = `${day} ${name[0].toUpperCase()}${name.slice(1)}`;
    return year ? `${label} ${year}` : label;
  };
  const [start, end] = value.split("/");
  if (!end) return one(start);
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  if (sy === ey && sm === em) return `${sd}–${one(end)}`;
  return `${one(start)} – ${one(end)}`;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
