import type { PreflightDocument } from "../types";
import { findZone, phraseRegExp, tokens } from "../text";
import { extractDates } from "./dates";
import { discoverFeature, extractFeatures } from "./features";
import { extractLimits } from "./limits";
import type { Claim, FeatureEntry, Lexicon } from "./model";
import { findPlans, scopeContext } from "./model";
import { extractPrices } from "./pricing";
import { statementsOf } from "./structure";
import { extractSupport } from "./support";
import { extractTimes, type TimeCarry } from "./times";

const cache = new WeakMap<PreflightDocument, Map<string, Claim[]>>();

/** The approved product a document mostly talks about, if any. */
function documentProduct(document: PreflightDocument, lexicon: Lexicon): string | null {
  const text = document.pages.map((page) => `${page.label ?? ""}\n${page.text}`).join("\n");
  let best: string | null = null;
  let most = 0;
  for (const product of lexicon.products) {
    const count = (text.match(phraseRegExp(product, "gi")) ?? []).length;
    if (count > most) {
      best = product;
      most = count;
    }
  }
  return best;
}

/**
 * Extract every checkable claim from a document. Pure and deterministic:
 * the same document and lexicon always give the same claims, so results are
 * cached per document object.
 */
export function extractClaims(document: PreflightDocument, lexicon: Lexicon, asOf: string): Claim[] {
  const documentText = document.pages.map((page) => page.text).join("\n\n");
  const key = `${asOf}|${lexicon.signature}`;
  const cached = cache.get(document)?.get(key);
  if (cached) return cached;

  const product = documentProduct(document, lexicon);
  const claims: Claim[] = [];
  const carry: TimeCarry = { event: null, date: null };
  for (const page of document.pages) {
    let previousFeature: FeatureEntry | null = null;
    for (const statement of statementsOf(page, document.type)) {
      if (!statement.prior.trim()) previousFeature = null;
      if (lexicon.draft) {
        const found = discoverFeature(statement.text, lexicon);
        if (found && !lexicon.features.some((entry) => entry.key === found.key)) lexicon.features.push(found);
      }
      const context = scopeContext(statement, lexicon, product, documentText);
      // A question states nothing: "Is SSO available on Starter?" is not a claim that it is.
      const question = /\?\s*$/.test(statement.text);
      if (!question) claims.push(...extractPrices(context, asOf), ...extractLimits(context), ...extractSupport(context));
      const features = extractFeatures(context, lexicon, previousFeature);
      previousFeature = features.feature ?? previousFeature;
      if (question) continue;
      const dates = extractDates(context, lexicon);
      if (lexicon.draft && dates.length) {
        // Remember the event (and its day, if it is a single day) for time sentences that follow.
        const subject = dates[0].subject!;
        carry.event = { factId: null, subject, tokens: tokens(subject), cue: "time" };
        carry.date = typeof dates[0].value === "string" && !dates[0].value.includes("/") ? dates[0].value : null;
      }
      claims.push(...features.claims, ...dates, ...extractTimes(context, lexicon, carry));
      // "All Forum times are Central Time (CT)." applies to the times already drafted for that event.
      const declared = lexicon.draft && carry.event && /\btimes? (?:are|is)\b/i.test(statement.text) ? findZone(statement.text) : null;
      if (declared) {
        for (const claim of claims) if (claim.category === "time" && claim.subject === carry.event!.subject && !claim.scope.timeZone) claim.scope.timeZone = declared;
      }
    }
  }

  if (!cache.has(document)) cache.set(document, new Map());
  cache.get(document)!.set(key, claims);
  return claims;
}

const NOT_A_PRODUCT = /\b(?:Systems|Inc|Ltd|Marketing|Union|Team|Centre|Center|Guide|Sheet|Programme|Program|Department)\b/;

/**
 * A lexicon for drafting facts from an authoritative document: plan names are
 * read from "X plan" wording and the product from the document's title.
 */
export function draftLexicon(document: PreflightDocument, productHint?: string): Lexicon {
  const text = document.pages.map((page) => page.text).join("\n");
  const empty: Lexicon = { products: [], plans: [], features: [], events: [], timeEvents: [], limitUnits: [], draft: true, signature: "" };
  const titleLine = (document.pages[0]?.text.split("\n")[0] ?? document.pages[0]?.label ?? "").trim();
  const brand = /^[A-Z][A-Za-z0-9]+/.exec(titleLine)?.[0] ?? "";
  const found = new Set(findPlans(text, empty).map((plan) => plan.name));
  // Plans named without the word "plan": the subject of a price sentence ("Fleet Pro costs $32 …",
  // "A Hot Desk membership costs €180 …"), with the brand name in front dropped.
  const priced = /(?:^|[.!?][ \t]+|\n|,[ \t]+)(?:(?:[Tt]he|[Aa]n?)[ \t]+)?((?:[A-Z][A-Za-z0-9+]*[ \t]+){0,3}[A-Z][A-Za-z0-9+]*)(?:[ \t]+(?:plan|membership|subscription|tier|edition|package))?[ \t]+(?:costs?|is priced at|is|was)[ \t]+(?:US\$|\$|€|£|₹)/g;
  for (const match of text.matchAll(priced)) {
    let name = match[1].trim().replace(/^(?:The|An?)\s+/, "");
    if (brand && name.startsWith(`${brand} `)) name = name.slice(brand.length + 1);
    if (!name || name === brand || /^(?:Until|From|Since|Before|After|Pricing|Prices?|It|This|That)\b/.test(name)) continue;
    if ([...found].some((known) => known.toLowerCase() === name.toLowerCase())) continue;
    found.add(name);
  }
  // A longer name wins over a shorter one it contains ("Fleet Pro" over "Pro").
  const plans = [...found].filter((name) => ![...found].some((other) => other !== name && other.toLowerCase().endsWith(` ${name.toLowerCase()}`)));

  let product = productHint ?? null;
  if (!product) {
    const title = titleLine.toLowerCase();
    const counts = new Map<string, number>();
    for (const match of text.matchAll(/\b[A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+){1,2}\b/g)) {
      const name = match[0].replace(/^(?:The|Our|Your|A|An|In|On|For|With|Until|From)\s+/, "");
      if (!name.includes(" ") || NOT_A_PRODUCT.test(name) || plans.some((plan) => name.split(" ").includes(plan))) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    // 1. A name from the body that the title also uses. 2. The start of the title
    // ("ACME DESK — APPROVED FACT SHEET"). 3. The most frequent name in the body.
    product = ranked.find(([name]) => title.includes(name.toLowerCase()))?.[0] ?? null;
    if (!product) {
      const lead = titleLine.split(/\s+[—–|:-]\s+|:\s+/)[0].trim();
      const words = lead.split(/\s+/);
      if (lead && words.length <= 4 && lead !== titleLine) {
        product = /[a-z]/.test(lead) ? lead : words.map((word) => word[0] + word.slice(1).toLowerCase()).join(" ");
      }
    }
    product ??= ranked[0]?.[0] ?? null;
  }
  return { ...empty, products: product ? [product] : [], plans, signature: `draft:${document.id}:${document.revision}:${product}` };
}
