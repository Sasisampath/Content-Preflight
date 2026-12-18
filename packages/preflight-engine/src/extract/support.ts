import { NUMBER_WORDS, parseNumberWords } from "../text";
import type { Claim, ScopeContext } from "./model";
import { resolvePlan, resolveProduct } from "./model";

const DURATION = new RegExp(`\\b(\\d+(?:\\.\\d+)?|${NUMBER_WORDS}|next|an?)[\\s-]?(business|working)?[\\s-]?(minutes?|mins?|hours?|hrs?|days?)\\b`, "gi");
const RESPONSE_CUE = /\b(?:first response|initial response|respon(?:se|ses|d|ds|ding)|repl(?:y|ies|ying)|hears? back|gets? back to|acknowledg\w+)\b/i;
const COMMITMENT_CUE = /\b(?:within|in under|in less than|under|sla|target|guarantee\w*|no later than|response time (?:is|of))\b|\d[\s-]?(?:hour|minute|day)\s+(?:first |initial )?response/i;
// A customer's own before-and-after numbers are a result, not a commitment.
const RESULT_NOT_COMMITMENT = /\b(?:cut|cuts|reduc\w+|improv\w+|dropp\w+|fell|averag\w+|median|went from|down from)\b/i;
const CRITICAL = /\b(?:critical|urgent|P1|priority[- ]1|sev(?:erity)?[- ]?1|high[- ]priority|outages?)\b/i;

/** Durations are compared in hours, kept separate for business time and clock time. */
export function normaliseDuration(amount: number, unit: string, business: boolean): { value: number; unit: string } {
  const kind = unit.toLowerCase();
  if (kind.startsWith("min")) return { value: amount / 60, unit: business ? "business_hour" : "hour" };
  if (kind.startsWith("h")) return { value: amount, unit: business ? "business_hour" : "hour" };
  return business ? { value: amount, unit: "business_day" } : { value: amount * 24, unit: "hour" };
}

export function formatDuration(value: number, unit: string): string {
  const plural = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;
  if (unit === "business_day") return plural(value, "business day");
  if (unit === "business_hour") return value < 1 ? `${Math.round(value * 60)} business minutes` : plural(value, "business hour");
  if (value < 1) return `${Math.round(value * 60)} minutes`;
  if (value >= 48 && value % 24 === 0) return plural(value / 24, "day");
  return plural(value, "hour");
}

export function extractSupport(context: ScopeContext): Claim[] {
  const { statement } = context;
  const text = statement.text;
  // In a table, the column heading ("First response") says what the cell is.
  const headings = (statement.page.annotations ?? []).filter((entry) => entry.start >= statement.start && entry.end <= statement.end).map((entry) => entry.context).join(" ");
  if (!RESPONSE_CUE.test(`${text} ${headings}`) || !COMMITMENT_CUE.test(text) || RESULT_NOT_COMMITMENT.test(text)) return [];
  const claims: Claim[] = [];
  DURATION.lastIndex = 0;
  let match: RegExpExecArray | null;
  const matches: RegExpExecArray[] = [];
  while ((match = DURATION.exec(text))) matches.push(match);
  if (!matches.length) return [];
  const metric = /\bresol\w+/i.test(text) && !/\bfirst response|initial response\b/i.test(text) ? "resolution" : "first_response";

  matches.forEach((found, index) => {
    const word = found[1].toLowerCase();
    const amount = /^\d/.test(word) ? Number(word) : /^(?:next|an?)$/.test(word) ? 1 : parseNumberWords(word);
    if (amount === null) return;
    const normal = normaliseDuration(amount, found[3], !!found[2]);
    const absolute = { start: statement.start + found.index, end: statement.start + found.index + found[0].length };
    const previousEnd = statement.start + (index ? matches[index - 1].index + matches[index - 1][0].length : 0);
    const nextStart = statement.start + (index + 1 < matches.length ? matches[index + 1].index : text.length);
    const plan = resolvePlan(context, absolute, previousEnd, nextStart, statement.start + matches[0].index);
    const product = resolveProduct(context, absolute);
    const nearby = text.slice(index ? matches[index - 1].index + matches[index - 1][0].length : 0, index + 1 < matches.length ? matches[index + 1].index : text.length);
    const critical = CRITICAL.test(nearby);
    claims.push({
      category: "support",
      key: `support:${metric}`,
      subject: null,
      attribute: metric === "resolution" ? "Resolution time" : "First response time",
      value: normal.value,
      unit: normal.unit,
      valueText: found[0],
      valueSpan: absolute,
      rewrite: (fact) => (typeof fact.value === "number" && fact.unit ? formatDuration(fact.value, fact.unit) : null),
      page: statement.page.number,
      statement: { start: statement.start, end: statement.end },
      scope: { product: product.product?.name ?? null, plan: plan.plan?.name ?? null, ...(critical ? { severity: "critical" as const } : {}) },
      otherProduct: !!product.product && !product.product.known,
      unknownPlan: !!plan.plan && !plan.plan.known,
      scopeNotes: [plan.note, product.note, critical ? "applies to critical issues" : "no severity stated"],
      temporal: "current",
      temporalNote: null,
      startingFrom: false,
      implied: false,
      factIds: [],
      aliases: [],
    });
  });
  return claims;
}
