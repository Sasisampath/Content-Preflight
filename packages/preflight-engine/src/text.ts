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
  // March 9 (no year)
  run(`\\b(${MONTH_PATTERN})\\s+${DAY}\\b(?!,?\\s+\\d{4})(?!\\s?[:.]\\d)`, (m) => {
    // "may" is usually a verb; it is a month after a preposition, or when the date stands alone on its line.
    const alone = /(?:^|\n)\s*$/.test(text.slice(0, m.index)) && /^\s*(?:\n|$)/.test(text.slice(m.index + m[0].length)) && /^M/.test(m[1]);
    if (/^may$/i.test(m[1]) && !alone && !/\b(?:on|by|until|before|after|from|since)\s+$/i.test(text.slice(0, m.index))) return;
    const value = iso(2000, monthIndex(m[1]), +m[2]);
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

// ── Numbers written as words ─────────────────────────────────────────────

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const MULTIPLIERS: Record<string, number> = { hundred: 100, thousand: 1000, million: 1000000 };
const TENS_PATTERN = `(?:${Object.keys(TENS).join("|")})(?:[- ](?:${SMALL.slice(1, 10).join("|")}))?`;
const SMALL_PATTERN = `(?:${[...SMALL.slice(1)].reverse().join("|")})`;
/** "five", "twenty-five", "two hundred", "a thousand", "a dozen". Source for building larger patterns. */
export const NUMBER_WORDS = `(?:(?:${TENS_PATTERN}|${SMALL_PATTERN}|a)\\s+(?:hundred|thousand|million)|${TENS_PATTERN}|${SMALL_PATTERN}|a dozen)`;

/** The value of a number written in words, or null when the text is not one. */
export function parseNumberWords(input: string): number | null {
  const text = input.toLowerCase().trim().replace(/\s+/g, " ");
  if (text === "a dozen") return 12;
  const parts = text.split(" ");
  let multiplier = 1;
  if (parts.length > 1 && MULTIPLIERS[parts[parts.length - 1]]) multiplier = MULTIPLIERS[parts.pop()!];
  const base = parts.join(" ");
  if (base === "a") return multiplier > 1 ? multiplier : null;
  const [tens, unit] = base.split(/[- ]/);
  let value: number;
  if (TENS[tens] !== undefined) value = TENS[tens] + (unit ? SMALL.indexOf(unit) : 0);
  else if (!unit && SMALL.includes(tens)) value = SMALL.indexOf(tens);
  else return null;
  return value * multiplier;
}

// ── Clock times ──────────────────────────────────────────────────────────

export interface TimeMention extends Span {
  text: string;
  /** 24-hour "HH:MM". */
  value: string;
  /** The other reading of a time written without am/pm ("7:00" could be 19:00); null when unambiguous. */
  alt: string | null;
  /** Normalised time zone written next to the time, or null. */
  zone: string | null;
  /** The second time of a range such as "10 AM – 4 PM". */
  rangeEnd: boolean;
  /** How it was written, so a correction can keep the same style. */
  style: { meridiem: string | null; minutes: boolean; separator: string; space: boolean; padded: boolean };
}

const MERIDIEM = "(a\\.m\\.|p\\.m\\.|am|pm)(?![a-z])";
const RANGE_DASH = "\\s?(?:-|–|—|to|until|till)\\s?";
const ZONE_NAME = "(?:UTC|GMT)(?:\\s?[+-]\\s?\\d{1,2}(?::?\\d{2})?)?|IST|E[SD]?T|C[SD]?T|M[SD]?T|P[SD]?T|BST|CES?T|EES?T|WES?T|SGT|JST|AE[SD]T|HKT|GST|NZ[SD]T|(?:[A-Z][a-z]+(?: [A-Z][a-z]+)?|[A-Z]{2,3}|eastern|pacific|central|mountain) [Tt]ime|Eastern|Pacific|Mountain|local time";
const ZONE_AFTER = new RegExp(`^\\s?\\(?(${ZONE_NAME})\\b\\)?(?:\\s?\\((${ZONE_NAME})\\))?`);
const ZONE_ALIASES: Array<[RegExp, string]> = [
  [/^(?:E[SD]?T|EASTERN(?: TIME)?)$/, "ET"],
  [/^(?:P[SD]?T|PACIFIC(?: TIME)?)$/, "PT"],
  [/^(?:C[SD]T|CT|CENTRAL TIME)$/, "CT"],
  [/^(?:M[SD]?T|MOUNTAIN(?: TIME)?)$/, "MT"],
  [/^(?:CES?T|CENTRAL EUROPEAN TIME)$/, "CET"],
  [/^(?:GMT|UK TIME|LONDON TIME)$/, "GMT"],
  [/^EES?T$/, "EET"],
  [/^WES?T$/, "WET"],
  [/^AE[SD]T$/, "AET"],
  [/^NZ[SD]T$/, "NZT"],
];

function normaliseZone(text: string): string | null {
  const upper = text.toUpperCase().replace(/\s+/g, " ").trim();
  if (upper === "LOCAL TIME") return null;
  for (const [pattern, name] of ZONE_ALIASES) if (pattern.test(upper)) return name;
  return upper.replace(/\s?([+-])\s?/, "$1");
}

/** A time zone named anywhere in a sentence; an abbreviation in brackets wins ("Pacific Time (PT)"). */
export function findZone(text: string): string | null {
  const bracketed = new RegExp(`\\((${ZONE_NAME})\\)`).exec(text);
  if (bracketed) return normaliseZone(bracketed[1]);
  const plain = new RegExp(`(?:^|\\s)(${ZONE_NAME})\\b`).exec(text);
  return plain ? normaliseZone(plain[1]) : null;
}

const clock = (hour: number, minute: number) => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

function to24(hour: number, meridiem: string): number {
  const pm = /^p/i.test(meridiem);
  return (hour % 12) + (pm ? 12 : 0);
}

/**
 * Find clock times: "10 AM", "10:30am", "10.30 p.m.", "14:00", "noon",
 * and ranges that share one am/pm ("10–11:30 AM"). A bare hour with no
 * minutes and no am/pm ("at 10") is not read: it is too easily something else.
 */
export function findTimes(text: string): TimeMention[] {
  const found: TimeMention[] = [];
  const taken = (start: number, end: number) => found.some((other) => start < other.end && other.start < end);
  const add = (start: number, raw: string, hour: number, minute: number, alt: string | null, rangeEnd: boolean, style: TimeMention["style"]) => {
    if (hour > 23 || minute > 59 || taken(start, start + raw.length)) return;
    found.push({ start, end: start + raw.length, text: raw, value: clock(hour, minute), alt, zone: null, rangeEnd, style });
  };
  const notAfter = (index: number) => index > 0 && /[\d:.$€£₹/]/.test(text[index - 1]);
  let match: RegExpExecArray | null;

  // 10–11:30 AM: the first time takes the same am/pm unless that would put it after the second.
  const shared = new RegExp(`(\\d{1,2})(?:([:.])(\\d{2}))?${RANGE_DASH}(\\d{1,2})(?:([:.])(\\d{2}))?(\\s?)${MERIDIEM}`, "gi");
  while ((match = shared.exec(text))) {
    if (notAfter(match.index)) continue;
    const firstText = match[0].slice(0, match[1].length + (match[2] ? 1 + match[3].length : 0));
    const firstHour = Number(match[1]);
    const secondHour = Number(match[4]);
    if (firstHour < 1 || firstHour > 12 || secondHour < 1 || secondHour > 12) continue;
    const end24 = to24(secondHour, match[8]) * 60 + Number(match[6] ?? 0);
    let start24 = to24(firstHour, match[8]) * 60 + Number(match[3] ?? 0);
    if (start24 >= end24) start24 = to24(firstHour, /^p/i.test(match[8]) ? "am" : "pm") * 60 + Number(match[3] ?? 0);
    if (start24 >= end24) continue;
    const style = { meridiem: null, minutes: !!match[3], separator: match[2] ?? ":", space: false, padded: false };
    add(match.index, firstText, Math.floor(start24 / 60), start24 % 60, null, false, { ...style, meridiem: "" });
  }

  const withMeridiem = new RegExp(`(\\d{1,2})(?:([:.])(\\d{2}))?(\\s?)${MERIDIEM}`, "gi");
  while ((match = withMeridiem.exec(text))) {
    if (notAfter(match.index)) continue;
    const hour = Number(match[1]);
    if (hour < 1 || hour > 12) continue;
    add(match.index, match[0], to24(hour, match[5]), Number(match[3] ?? 0), null, false, { meridiem: match[5], minutes: !!match[3], separator: match[2] ?? ":", space: !!match[4], padded: false });
  }

  const bare = /(\d{1,2}):([0-5]\d)(?![\d:])/g;
  while ((match = bare.exec(text))) {
    if (notAfter(match.index)) continue;
    const hour = Number(match[1]);
    if (hour > 23) continue;
    const padded = match[1].length === 2 && match[1][0] === "0";
    // "10:00" may be morning or evening; "09:00" and "14:00" are 24-hour times.
    const alt = !padded && hour >= 1 && hour <= 12 ? clock(hour === 12 ? 0 : hour + 12, Number(match[2])) : null;
    add(match.index, match[0], hour, Number(match[2]), alt, false, { meridiem: null, minutes: true, separator: ":", space: false, padded });
  }

  const words = /\b(noon|midday|midnight)\b/gi;
  while ((match = words.exec(text))) {
    if (/\b12\s*$/.test(text.slice(0, match.index))) continue;
    add(match.index, match[0], /midnight/i.test(match[0]) ? 0 : 12, 0, null, false, { meridiem: "PM", minutes: false, separator: ":", space: true, padded: false });
  }

  found.sort((a, b) => a.start - b.start);
  found.forEach((time, index) => {
    const zone = ZONE_AFTER.exec(text.slice(time.end));
    if (zone) time.zone = normaliseZone(zone[2] ?? zone[1]);
    if (index > 0) {
      const between = text.slice(found[index - 1].end, time.start);
      if (new RegExp(`^${RANGE_DASH}$`, "i").test(between) || /^\s?(?:and|&)\s?$/i.test(between) && /\bbetween\s*$/i.test(text.slice(0, found[index - 1].start))) time.rangeEnd = true;
    }
  });
  // "10 AM – 4 PM IST": the zone belongs to both ends.
  found.forEach((time, index) => {
    if (time.rangeEnd && time.zone && !found[index - 1].zone) found[index - 1].zone = time.zone;
  });
  return found;
}

/** Write a 24-hour "HH:MM" value the way `like` was written; "10:00 AM" style when there is nothing to copy. */
export function formatTime(value: string, like?: TimeMention["style"] | null): string {
  const [hour, minute] = value.split(":").map(Number);
  const mm = String(minute).padStart(2, "0");
  if (like && like.meridiem === null) return `${like.padded ? String(hour).padStart(2, "0") : hour}:${mm}`;
  const hour12 = ((hour + 11) % 12) + 1;
  const pm = hour >= 12;
  if (!like) return `${hour12}:${mm} ${pm ? "PM" : "AM"}`;
  const digits = like.minutes || minute !== 0 ? `${hour12}${like.separator}${mm}` : `${hour12}`;
  // The first time of "10–11 AM" shares the second's am/pm, so only the digits are written.
  if (like.meridiem === "") return digits;
  const sample = like.meridiem ?? "AM";
  const letter = /^[AP]/.test(sample) ? (pm ? "P" : "A") : pm ? "p" : "a";
  return `${digits}${like.space ? " " : ""}${letter}${sample.slice(1)}`;
}
