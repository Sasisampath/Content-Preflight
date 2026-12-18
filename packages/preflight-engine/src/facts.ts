import type { ApprovedFact, FactScope, PreflightDocument } from "./types";
import { findDates, findTimes, hash, today } from "./text";
import { draftLexicon, extractClaims } from "./extract/claims";
import { findMoney } from "./extract/pricing";

function canonicalScope(scope: FactScope): string {
  return (Object.keys(scope) as Array<keyof FactScope>)
    .sort()
    .filter((key) => scope[key] !== undefined && scope[key] !== null)
    .map((key) => `${key}=${String(scope[key]).toLowerCase()}`)
    .join(";");
}

/** Stable fact id: what the fact is about, never what its value is. */
export function factId(fact: Pick<ApprovedFact, "category" | "subject" | "key" | "scope" | "effectiveUntil">): string {
  const variant = fact.effectiveUntil ? `until:${fact.effectiveUntil}` : "";
  return `fact_${hash([fact.category, fact.subject.toLowerCase(), fact.key, canonicalScope(fact.scope), variant].join("|"))}`;
}

/** Fill in the id of a fact a reviewer typed in, and return it ready to use. */
export function createFact(input: Omit<ApprovedFact, "id" | "evidence" | "effectiveDate" | "effectiveUntil"> & Partial<Pick<ApprovedFact, "id" | "evidence" | "effectiveDate" | "effectiveUntil">>): ApprovedFact {
  const fact = { evidence: null, effectiveDate: null, effectiveUntil: null, ...input };
  return { ...fact, id: input.id ?? factId(fact) };
}

/**
 * Draft approved facts from the document a reviewer has designated as
 * authoritative. Every draft carries the exact excerpt it came from, and is
 * meant to be reviewed and edited before it is used. Claims whose scope the
 * document does not make clear are left out rather than guessed.
 */
export function extractApprovedFacts(document: PreflightDocument, options: { product?: string; asOf?: string } = {}): ApprovedFact[] {
  const asOf = options.asOf ?? today();
  const lexicon = draftLexicon(document, options.product);
  const claims = extractClaims(document, lexicon, asOf);
  const hasPlans = lexicon.plans.length > 0;
  const facts = new Map<string, ApprovedFact>();

  for (const claim of claims) {
    if (claim.otherProduct || claim.startingFrom) continue;
    if (claim.category !== "date" && claim.category !== "time" && hasPlans && !claim.scope.plan) continue;
    if (claim.temporal === "historical" && !claim.until) continue;
    const page = document.pages.find((entry) => entry.number === claim.page)!;
    const { product, plan, ...rest } = claim.scope;
    const scope: FactScope = {
      ...(product ? { product } : {}),
      ...(plan ? { plan } : {}),
      ...rest,
      ...(claim.category === "pricing" && !rest.per ? { per: "month" as const } : {}),
    };
    const fact = createFact({
      category: claim.category,
      subject: claim.category === "date" || claim.category === "time" ? claim.subject! : (product ?? document.name),
      attribute: claim.attribute,
      key: claim.key,
      value: claim.value,
      unit: claim.unit,
      scope,
      effectiveDate: claim.temporal === "historical" ? null : (claim.from ?? document.versionInfo.effectiveDate),
      effectiveUntil: claim.temporal === "historical" ? claim.until! : null,
      ...(claim.aliases.length && claim.category !== "time" ? { aliases: claim.aliases } : {}),
      evidence: { documentId: document.id, page: claim.page, excerpt: page.text.slice(claim.statement.start, claim.statement.end) },
    });
    if (!facts.has(fact.id)) facts.set(fact.id, fact);
  }
  return [...facts.values()];
}

/**
 * Does the fact's evidence excerpt still state the fact's value? It stops
 * doing so when a reviewer edits the value, and the excerpt must then no
 * longer be shown as support for it.
 */
export function evidenceSupports(fact: ApprovedFact): boolean {
  const excerpt = fact.evidence?.excerpt;
  if (!excerpt) return false;
  if (typeof fact.value === "boolean") return true;
  if (fact.category === "pricing") return findMoney(excerpt).some((money) => Math.abs(money.amount - Number(fact.value)) < 0.005);
  if (fact.category === "time") return findTimes(excerpt).some((time) => time.value === fact.value || time.alt === fact.value);
  if (fact.category === "date") {
    const wanted = String(fact.value);
    return findDates(excerpt).some((date) => date.value === wanted || date.value.split("/")[0] === wanted);
  }
  if (fact.value === "unlimited") return /unlimited/i.test(excerpt);
  const amount = Number(fact.value);
  const numbers = (excerpt.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((text) => Number(text.replace(/,/g, "")));
  // Storage and durations are normalised (1 TB = 1000 GB, 1 day = 24 hours), so check the common spellings.
  return numbers.some((number) => [number, number * 1000, number * 24, number / 60].some((candidate) => Math.abs(candidate - amount) < 1e-9));
}
