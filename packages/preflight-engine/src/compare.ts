import type { ApprovedFact, Finding, PreflightDocument, Status } from "./types";
import { formatDate, formatTime, hash } from "./text";
import type { Claim } from "./extract/model";
import { amountFor, formatMoney } from "./extract/pricing";
import { formatLimit, plural } from "./extract/limits";
import { formatDuration } from "./extract/support";
import { evidenceSupports } from "./facts";

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const isCurrent = (fact: ApprovedFact, asOf: string) => (!fact.effectiveDate || fact.effectiveDate <= asOf) && (!fact.effectiveUntil || fact.effectiveUntil >= asOf);
const isSuperseded = (fact: ApprovedFact, asOf: string) => !!fact.effectiveUntil && fact.effectiveUntil < asOf;
const isFuture = (fact: ApprovedFact, asOf: string) => !!fact.effectiveDate && fact.effectiveDate > asOf;

/** The approved value in words, for reasons and the UI. */
export function describeFact(fact: ApprovedFact): string {
  if (fact.category === "pricing" && typeof fact.value === "number") {
    const parts = [formatMoney(fact.value, fact.scope.currency ?? fact.unit ?? "USD")];
    if (fact.scope.perUnit) parts.push(`per ${fact.scope.perUnit}`);
    parts.push(`per ${fact.scope.per ?? "month"}`);
    if (fact.scope.billingPeriod) parts.push(`billed ${fact.scope.billingPeriod === "annual" ? "annually" : "monthly"}`);
    return parts.join(" ");
  }
  if (fact.category === "date" && typeof fact.value === "string") return formatDate(fact.value);
  if (fact.category === "time" && typeof fact.value === "string") {
    return `${formatTime(fact.value)}${fact.scope.timeZone ? ` ${fact.scope.timeZone}` : ""}${fact.scope.date ? ` on ${formatDate(fact.scope.date)}` : ""}`;
  }
  if (fact.category === "feature") return fact.value ? "available" : "not available";
  if (fact.category === "support" && typeof fact.value === "number" && fact.unit) {
    return `${formatDuration(fact.value, fact.unit)}${fact.scope.severity === "critical" ? " for critical issues" : ""}`;
  }
  if (fact.category === "limit") {
    const kind = fact.key.split(":")[1] ?? "";
    const amount = formatLimit(fact.value as number | string, kind);
    const noun = kind === "storage" ? "of storage" : plural(kind.replace(/^api /, "API "));
    return `${amount} ${noun}${fact.scope.per ? ` per ${fact.scope.per}` : ""}`;
  }
  return String(fact.value);
}

function planLabel(plan: string | null | undefined): string {
  return plan ? `the ${plan} plan` : "an unnamed plan";
}

interface Verdict {
  status: Status;
  fact: ApprovedFact | null;
  reason: string;
  /** False when the document itself should not be changed (history, missing scope). */
  correct?: boolean;
}

function comparePrice(claim: Claim, pool: ApprovedFact[], archived: boolean, asOf: string): Verdict {
  const amount = Number(claim.value);
  const stated = `${claim.valueText}${claim.scope.per ? ` per ${claim.scope.per}` : ""}`;
  const inCurrency = pool.filter((fact) => same(fact.scope.currency ?? fact.unit, claim.unit));
  if (!inCurrency.length) {
    return { status: "insufficient_evidence", fact: null, reason: `States ${stated} for ${planLabel(claim.scope.plan)}, but there is no approved ${claim.unit} price for that plan. Prices in different currencies are not compared.` };
  }
  const billingFits = (fact: ApprovedFact) => !claim.scope.billingPeriod || !fact.scope.billingPeriod || fact.scope.billingPeriod === claim.scope.billingPeriod;
  const equals = (fact: ApprovedFact) => {
    const expected = amountFor(fact, claim.scope.per);
    return expected !== null && Math.abs(expected - amount) < 0.005;
  };
  const current = inCurrency.filter((fact) => isCurrent(fact, asOf));
  const superseded = inCurrency.filter((fact) => isSuperseded(fact, asOf) && billingFits(fact));
  const preferred = (facts: ApprovedFact[]) => facts.find((fact) => fact.scope.billingPeriod === (claim.scope.billingPeriod ?? "monthly")) ?? facts[0] ?? null;

  if (claim.temporal === "historical") {
    const earlier = superseded.find(equals);
    return {
      status: "historical",
      fact: preferred(current.filter(billingFits)) ?? preferred(current),
      reason: earlier
        ? `Presented as a past price (${claim.temporalNote}). It matches the price that was approved until ${formatDate(earlier.effectiveUntil!)}, so it is not a contradiction.`
        : `Presented as a past price (${claim.temporalNote}), so it is not compared with the current approved price. No earlier approved price is on record to check it against.`,
    };
  }
  if (claim.temporal === "future") {
    const upcoming = inCurrency.filter((fact) => isFuture(fact, asOf) && billingFits(fact));
    const match = upcoming.find(equals);
    if (match) return { status: "verified", fact: match, reason: `Matches the approved price that ${claim.temporalNote}.` };
    return { status: "insufficient_evidence", fact: preferred(current), reason: `States a future price (${claim.temporalNote}), but no approved price for that date exists to check it against.` };
  }

  const candidates = current.filter(billingFits);
  if (!candidates.length) {
    return { status: "insufficient_evidence", fact: preferred(current), reason: `States ${stated} for ${planLabel(claim.scope.plan)} with ${claim.scope.billingPeriod} billing, but there is no approved price for that billing period.` };
  }
  const comparable = candidates.filter((fact) => amountFor(fact, claim.scope.per) !== null);
  if (!comparable.length) {
    return { status: "insufficient_evidence", fact: preferred(candidates), reason: `States ${stated}, but the approved price is quoted per ${candidates[0].scope.per ?? "month"} with ${candidates[0].scope.billingPeriod ?? "unspecified"} billing, so the two cannot be compared.` };
  }
  const match = comparable.find(equals);
  if (match) {
    const converted = claim.scope.per && claim.scope.per !== (match.scope.per ?? "month");
    const assumed = !claim.scope.billingPeriod && comparable.length > 1 ? ` The billing period is not stated; the amount equals the approved ${match.scope.billingPeriod} price.` : "";
    return {
      status: "verified",
      fact: match,
      reason: converted
        ? `Matches the approved price after normalising: ${describeFact(match)} is ${formatMoney(amountFor(match, claim.scope.per)!, String(claim.unit))} per ${claim.scope.per}.`
        : `Matches the approved price for ${planLabel(claim.scope.plan)}: ${describeFact(match)}.${assumed}`,
    };
  }
  const target = preferred(comparable)!;
  if (archived) {
    return { status: "historical", fact: target, reason: `This document describes itself as archived, so ${stated} is treated as a historical price and not as a contradiction of the current ${describeFact(target)}.` };
  }
  const earlier = superseded.find(equals);
  if (earlier) {
    const replacement = comparable.find((fact) => fact.scope.billingPeriod === earlier.scope.billingPeriod) ?? target;
    return { status: "outdated", fact: replacement, reason: `States ${stated} for ${planLabel(claim.scope.plan)}. That price was approved until ${formatDate(earlier.effectiveUntil!)}; the approved price is now ${describeFact(replacement)}.` };
  }
  const unstated = !claim.scope.billingPeriod && comparable.length > 1 ? ` No billing period is stated, and the amount matches none of the approved prices for this plan (${comparable.map(describeFact).join("; ")}).` : "";
  return { status: "conflict", fact: target, reason: `States ${stated} for ${planLabel(claim.scope.plan)}. The approved price is ${describeFact(target)}.${unstated}` };
}

function compareSimple(claim: Claim, pool: ApprovedFact[], archived: boolean, asOf: string): Verdict {
  const current = pool.filter((fact) => isCurrent(fact, asOf));
  if (!current.length) return { status: "insufficient_evidence", fact: null, reason: `No approved value is currently in effect for ${claim.attribute.toLowerCase()} on ${planLabel(claim.scope.plan)}.` };

  let candidates = current;
  if (claim.category === "support") {
    if (claim.scope.severity) {
      candidates = current.filter((fact) => fact.scope.severity === claim.scope.severity);
      if (!candidates.length) return { status: "insufficient_evidence", fact: current[0], reason: `States a ${claim.scope.severity}-issue response time, but the approved commitment for ${planLabel(claim.scope.plan)} does not cover that severity.` };
    }
  }

  const unitsComparable = (fact: ApprovedFact) => fact.unit === claim.unit || (claim.category === "support" && fact.unit?.replace("business_", "") === claim.unit);
  const equals = (fact: ApprovedFact) => {
    if (typeof fact.value === "number" && typeof claim.value === "number") return unitsComparable(fact) && Math.abs(fact.value - claim.value) < 1e-9;
    return fact.value === claim.value;
  };
  const match = candidates.find(equals);
  const feature = claim.category === "feature";
  const lower = (text: string) => text.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase()).replace(/^Api\b/, "API");
  const subject = feature ? `${claim.attribute} on ${planLabel(claim.scope.plan)}` : `${lower(claim.attribute)} for ${planLabel(claim.scope.plan)}`;
  const statedValue = feature ? (claim.value ? "available" : "not available") : claim.valueText;
  const states = feature ? `States that ${claim.attribute} is ${statedValue} on ${planLabel(claim.scope.plan)}.` : `States ${claim.valueText} as the ${subject}.`;
  const approvedIs = (fact: ApprovedFact) => (feature ? `Approved: it is ${describeFact(fact)} on that plan.` : `The approved value is ${describeFact(fact)}.`);
  if (match) {
    const how = claim.implied ? " (implied by “only”)" : "";
    return { status: "verified", fact: match, reason: `Matches the approved ${subject}: ${describeFact(match)}${how}.` };
  }
  if (claim.category === "support" && !claim.scope.severity && candidates.every((fact) => fact.scope.severity)) {
    return { status: "insufficient_evidence", fact: candidates[0], reason: `States a response time of ${claim.valueText} without saying which issues it covers. The approved commitment for ${planLabel(claim.scope.plan)} is ${describeFact(candidates[0])}, so the two cannot be compared.` };
  }
  const target = candidates.find((fact) => !fact.scope.severity) ?? candidates[0];
  if (archived) return { status: "historical", fact: target, reason: `This document describes itself as archived, so “${statedValue}” is treated as historical.` };
  const earlier = pool.find((fact) => isSuperseded(fact, asOf) && equals(fact));
  if (earlier) return { status: "outdated", fact: target, reason: `${states} That was approved until ${formatDate(earlier.effectiveUntil!)}. ${approvedIs(target)}` };
  const implied = claim.implied ? " The statement says “only”, which implies it is not available on this plan." : "";
  return { status: "conflict", fact: target, reason: `${states} ${approvedIs(target)}${implied}` };
}

function compareDate(claim: Claim, facts: ApprovedFact[], archived: boolean, asOf: string): Verdict | null {
  const pool = facts.filter((fact) => claim.factIds.includes(fact.id));
  const fact = pool.find((entry) => isCurrent(entry, asOf)) ?? pool[0];
  if (!fact || typeof fact.value !== "string") return null;
  const stated = String(claim.value);
  const strip = (value: string) => (stated.startsWith("0000") ? value.replace(/\b\d{4}-/g, "0000-") : value);
  const approved = strip(fact.value);
  const [rangeStart, rangeEnd] = approved.split("/");
  const within = !stated.includes("/") && !!rangeEnd && stated >= rangeStart && stated <= rangeEnd;
  const matches = approved === stated || within;
  const name = `“${fact.subject}”`;
  if (matches) {
    const partial = approved !== stated ? " (the statement gives one day of it)" : stated.startsWith("0000") ? " (the statement gives no year)" : "";
    return { status: "verified", fact, reason: `Matches the approved date for ${name}: ${describeFact(fact)}${partial}.` };
  }
  if (archived) return { status: "historical", fact, reason: `This document describes itself as archived, so the date ${claim.valueText} is treated as historical.` };
  return { status: "conflict", fact, reason: `States ${claim.valueText} for ${name}. The approved date is ${describeFact(fact)}.` };
}

const KIND_LABEL: Record<string, string> = { "time:start": "start time", "time:end": "end time", "time:doors": "doors-open time" };

/** The same day? A date written without a year matches on day and month. */
function sameDay(a: string, b: string): boolean {
  return a === b || ((a.startsWith("0000") || b.startsWith("0000")) && a.slice(5) === b.slice(5));
}

/**
 * Clock times are compared only for the same event, the same kind of time
 * (start, end, doors) and the same day. Time zones are never converted.
 */
function compareTime(claim: Claim, facts: ApprovedFact[], archived: boolean, asOf: string): Verdict | null {
  const forEvent = facts.filter((fact) => fact.category === "time" && same(fact.subject, claim.subject) && isCurrent(fact, asOf));
  if (!forEvent.length) return null;
  const label = KIND_LABEL[claim.key] ?? "time";
  const name = `“${claim.subject}”`;
  const stated = `${claim.valueText}${claim.scope.timeZone ? ` ${claim.scope.timeZone}` : ""}`;
  let pool = forEvent.filter((fact) => fact.key === claim.key);
  if (!pool.length) {
    return { status: "insufficient_evidence", fact: null, reason: `States ${stated} as the ${label} of ${name}, but there is no approved ${label} for that event. A ${label} is not compared with a ${forEvent.map((fact) => KIND_LABEL[fact.key] ?? "time").filter((kind, index, all) => all.indexOf(kind) === index).join(" or ")}.` };
  }
  if (claim.scope.date) {
    const onDay = pool.filter((fact) => !fact.scope.date || sameDay(fact.scope.date, claim.scope.date!));
    if (!onDay.length) {
      return { status: "insufficient_evidence", fact: null, reason: `States ${stated} as the ${label} of ${name} on ${formatDate(claim.scope.date)}. The approved ${label} is for ${pool.map((fact) => formatDate(fact.scope.date!)).join(" and ")}, so the two are not compared.` };
    }
    pool = onDay;
  } else if (new Set(pool.map((fact) => fact.value)).size > 1) {
    return { status: "insufficient_evidence", fact: null, reason: `States ${stated} as the ${label} of ${name} without saying which day. The approved ${label} differs by day, so this cannot be confirmed or contradicted.` };
  }
  const equals = (fact: ApprovedFact) => fact.value === claim.value || claim.aliases.includes(String(fact.value));
  const zoneOf = (fact: ApprovedFact) => fact.scope.timeZone ?? null;
  const claimZone = claim.scope.timeZone ?? null;
  const sameZone = pool.filter((fact) => zoneOf(fact) === claimZone || !zoneOf(fact) || !claimZone);
  if (!sameZone.length) {
    return { status: "insufficient_evidence", fact: pool[0], reason: `States ${stated} as the ${label} of ${name}. The approved time is ${describeFact(pool[0])}. The time zones differ and are not converted, so the two are not compared.` };
  }
  const match = sameZone.find(equals);
  if (match) {
    const loose = claim.value !== match.value ? " (written without am or pm; read as the approved time)" : zoneOf(match) !== claimZone ? " (only one of the two states a time zone)" : "";
    return { status: "verified", fact: match, reason: `Matches the approved ${label} of ${name}: ${describeFact(match)}${loose}.` };
  }
  const target = sameZone[0];
  if (claimZone && !zoneOf(target)) {
    return { status: "insufficient_evidence", fact: target, reason: `States ${stated} as the ${label} of ${name}. The approved time is ${describeFact(target)} with no time zone, so it is unclear whether these are the same moment.` };
  }
  if (archived) return { status: "historical", fact: target, reason: `This document describes itself as archived, so the time ${stated} is treated as historical.` };
  const zoneNote = zoneOf(target) && !claimZone ? " The statement gives no time zone." : "";
  return { status: "conflict", fact: target, reason: `States ${stated} as the ${label} of ${name}. The approved ${label} is ${describeFact(target)}.${zoneNote}` };
}

function judge(claim: Claim, facts: ApprovedFact[], archived: boolean, asOf: string): Verdict | null {
  if (claim.category === "date") return compareDate(claim, facts, archived, asOf);
  if (claim.category === "time") return compareTime(claim, facts, archived, asOf);

  const sameKind = facts.filter((fact) => fact.category === claim.category && fact.key === claim.key);
  if (!sameKind.length) return null;
  // A different product is out of scope: nothing approved applies to it.
  if (claim.otherProduct) return null;
  const pool = claim.scope.product ? sameKind.filter((fact) => !fact.scope.product || same(fact.scope.product, claim.scope.product)) : sameKind;
  if (!pool.length) return null;

  const what = claim.category === "feature" ? `${claim.attribute} as ${claim.value ? "available" : "not available"}` : claim.valueText;
  const closest = () => pool.find((fact) => fact.value === claim.value && isCurrent(fact, asOf)) ?? null;
  if (claim.startingFrom && !claim.scope.plan) {
    return { status: "insufficient_evidence", fact: closest(), reason: `States a starting price of ${claim.valueText} without naming a plan, so it cannot be tied to one approved price.` };
  }
  if (!claim.scope.plan && pool.some((fact) => fact.scope.plan)) {
    return { status: "insufficient_evidence", fact: closest(), reason: `States ${what} but ${claim.scopeNotes[0]}. Approved values differ by plan, so this cannot be confirmed or contradicted.` };
  }
  if (!claim.scope.product && new Set(pool.map((fact) => fact.scope.product ?? "")).size > 1) {
    return { status: "insufficient_evidence", fact: null, reason: `States ${what} but no product is named, and approved values exist for more than one product.` };
  }
  const forPlan = claim.scope.plan ? pool.filter((fact) => same(fact.scope.plan, claim.scope.plan)) : pool;
  if (!forPlan.length) {
    return { status: "insufficient_evidence", fact: null, reason: `States ${what} for ${planLabel(claim.scope.plan)}, but there is no approved ${claim.attribute.toLowerCase()} for that plan.` };
  }
  return claim.category === "pricing" ? comparePrice(claim, forPlan, archived, asOf) : compareSimple(claim, forPlan, archived, asOf);
}

/** Compare every claim in a document with the approved facts. */
export function findingsFor(document: PreflightDocument, claims: Claim[], facts: ApprovedFact[], asOf: string): Finding[] {
  const findings: Finding[] = [];
  const seen = new Map<string, number>();
  for (const claim of claims) {
    const verdict = judge(claim, facts, document.versionInfo.archived, asOf);
    if (!verdict) continue;
    const page = document.pages.find((entry) => entry.number === claim.page)!;
    const excerpt = page.text.slice(claim.statement.start, claim.statement.end);
    const fact = verdict.fact;

    let proposedCorrection: string | null = null;
    if (fact && (verdict.status === "conflict" || verdict.status === "outdated") && claim.rewrite) {
      const replacement = claim.rewrite(fact, facts);
      const from = claim.valueSpan.start - claim.statement.start;
      const to = claim.valueSpan.end - claim.statement.start;
      if (replacement !== null && replacement !== excerpt.slice(from, to)) proposedCorrection = excerpt.slice(0, from) + replacement + excerpt.slice(to);
    }

    // Stable id: where the claim is and what it is about, not what was decided.
    // Built from the claim alone, so the id survives edits to approved facts and changes of status.
    const identity = [document.id, claim.key, claim.page, excerpt, claim.valueSpan.start - claim.statement.start, claim.scope.plan ?? "", claim.implied].join("|");
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);

    findings.push({
      id: `fnd_${hash(`${identity}|${occurrence}`)}`,
      documentId: document.id,
      factId: fact?.id ?? null,
      status: verdict.status,
      page: claim.page,
      excerpt,
      approvedExcerpt: fact && evidenceSupports(fact) ? fact.evidence!.excerpt : null,
      reason: verdict.reason,
      proposedCorrection,
      category: claim.category,
      location: document.type === "pdf" ? `Page ${claim.page}` : (page.label ?? `Section ${claim.page}`),
      span: { start: claim.statement.start, end: claim.statement.end },
      claimValue: claim.category === "feature" ? `${claim.value ? "available" : "not available"} on ${planLabel(claim.scope.plan)}` : claim.valueText,
      approvedValue: fact ? describeFact(fact) : null,
      scope: { product: claim.scope.product, plan: claim.scope.plan, details: [...claim.scopeNotes, ...(claim.temporalNote ? [claim.temporalNote] : [])] },
      method: "deterministic",
    });
  }
  return findings;
}
