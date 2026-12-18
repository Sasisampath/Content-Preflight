import type { ApprovedFact, ClaimCategory, FactScope, Page } from "../types";
import { phraseRegExp, tokens, type Span } from "../text";

/** One factual statement found in a document, normalised for comparison. */
export interface Claim {
  category: ClaimCategory;
  /** "price", "limit:user", "feature:<name>", "support:first_response", "date:<cue>". */
  key: string;
  /** Feature or event name; null for prices, limits and support. */
  subject: string | null;
  attribute: string;
  value: number | string | boolean;
  unit: string | null;
  /** The value exactly as written, and where it is on the page. */
  valueText: string;
  valueSpan: Span;
  /** What to put in place of valueSpan to state a given approved value; null when no rewrite is offered. */
  rewrite: ((fact: ApprovedFact, all: ApprovedFact[]) => string | null) | null;
  page: number;
  statement: Span;
  scope: Omit<FactScope, "product" | "plan"> & { product: string | null; plan: string | null };
  /** True when the statement names a product or plan that has no approved facts. */
  otherProduct: boolean;
  unknownPlan: boolean;
  scopeNotes: string[];
  temporal: "current" | "historical" | "future";
  temporalNote: string | null;
  /** ISO dates from wording such as "from 1 April" or "until 30 September". */
  from?: string;
  until?: string;
  /** "from $15": a lowest price, not the price of a particular plan. */
  startingFrom: boolean;
  /** Derived from wording such as "only on Enterprise" rather than stated outright. */
  implied: boolean;
  /** Approved facts whose subject this claim was matched to (dates and features). */
  factIds: string[];
  aliases: string[];
}

export interface Statement extends Span {
  page: Page;
  /** Whitespace-flattened statement text; offsets match the page text. */
  text: string;
  /** Flattened text of earlier sentences in the same block. */
  prior: string;
  subheading: string;
  heading: string;
}

export interface FeatureEntry {
  name: string;
  aliases: string[];
  key: string;
}

export interface EventEntry {
  factId: string | null;
  subject: string;
  tokens: string[];
  cue: string;
}

/** The names the extractors look for. Built from approved facts, or discovered when drafting facts. */
export interface Lexicon {
  products: string[];
  plans: string[];
  features: FeatureEntry[];
  events: EventEntry[];
  /** Events that have approved clock times, one entry per event. */
  timeEvents: EventEntry[];
  /** Kinds of plan limit named by the approved facts beyond the built-in ones ("vehicle", "guest pass"). */
  limitUnits: string[];
  /** Discover feature and event names from wording instead of matching known ones. */
  draft: boolean;
  signature: string;
}

export function featureKey(name: string): string {
  return `feature:${name.toLowerCase().replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim()}`;
}

/** "Single sign-on (SSO)" → ["Single sign-on (SSO)", "Single sign-on", "SSO"]. */
export function featureAliases(name: string): string[] {
  const aliases = [name.trim()];
  const match = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name.trim());
  if (match) aliases.push(match[1].trim(), match[2].trim());
  return [...new Set(aliases.filter(Boolean))];
}

export function buildLexicon(facts: ApprovedFact[]): Lexicon {
  const products = new Set<string>();
  const plans = new Set<string>();
  const features = new Map<string, FeatureEntry>();
  const events: EventEntry[] = [];
  const timeEvents = new Map<string, EventEntry>();
  const limitUnits = new Set<string>();
  for (const fact of facts) {
    if (fact.category === "limit") limitUnits.add(fact.key.split(":")[1] ?? "");
    if (fact.scope.product) products.add(fact.scope.product);
    if (fact.scope.plan) plans.add(fact.scope.plan);
    if (fact.category === "feature") {
      const entry = features.get(fact.key) ?? { name: fact.attribute, aliases: [], key: fact.key };
      for (const alias of [...featureAliases(fact.attribute), ...(fact.aliases ?? [])]) {
        if (!entry.aliases.some((known) => known.toLowerCase() === alias.toLowerCase())) entry.aliases.push(alias);
      }
      features.set(fact.key, entry);
    }
    if (fact.category === "date") {
      events.push({ factId: fact.id, subject: fact.subject, tokens: tokens(fact.subject), cue: fact.key.split(":")[1] ?? "date" });
    }
    if (fact.category === "time" && !timeEvents.has(fact.subject.toLowerCase())) {
      timeEvents.set(fact.subject.toLowerCase(), { factId: null, subject: fact.subject, tokens: tokens(fact.subject), cue: "time" });
    }
  }
  const lexicon = { products: [...products], plans: [...plans], features: [...features.values()], events, timeEvents: [...timeEvents.values()], limitUnits: [...limitUnits].filter(Boolean), draft: false };
  return { ...lexicon, signature: JSON.stringify(lexicon) };
}

export interface Mention extends Span {
  name: string;
  known: boolean;
}

const NOT_A_PLAN = new Set(
  "a all an annual any other these those some most many several both current each either every four free higher lower monthly new no old one our paid per pricing same that the this three two which yearly your billing existing potential prospective happy loyal returning future former team staff".split(
    " ",
  ),
);

/** Plan names in a piece of text: approved ones, plus any other "X plan" or "X tier". */
export function findPlans(text: string, lexicon: Lexicon): Mention[] {
  const mentions: Mention[] = [];
  for (const plan of lexicon.plans) {
    const pattern = phraseRegExp(plan, "g");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) mentions.push({ start: match.index, end: match.index + match[0].length, name: plan, known: true });
  }
  // "Gold plan", "Gold members": a capitalised name in front of a plan word. Sentence-initial words are not names.
  const generic = /\b([A-Z][A-Za-z0-9+]*)\s+(?:plans?|tiers?|editions?|packages?|members|customers|subscribers|membership)\b/g;
  let match: RegExpExecArray | null;
  while ((match = generic.exec(text))) {
    const name = match[1];
    if (NOT_A_PLAN.has(name.toLowerCase())) continue;
    if (lexicon.plans.some((plan) => plan.toLowerCase() === name.toLowerCase())) continue;
    const loose = /^(?:members|customers|subscribers|membership)$/i.test(match[0].slice(name.length).trim());
    if (loose && (lexicon.draft || lexicon.products.some((product) => product.toLowerCase().split(/\s+/).includes(name.toLowerCase())))) continue;
    if (mentions.some((other) => match!.index < other.end && other.start < match!.index + name.length)) continue;
    mentions.push({ start: match.index, end: match.index + name.length, name, known: false });
  }
  return mentions.sort((a, b) => a.start - b.start);
}

/**
 * Product names in a piece of text. Besides the approved products, a name
 * that shares an approved product's brand word ("Tessera Vault" next to
 * "Tessera Relay") is recognised as a different product.
 */
const NOT_A_PRODUCT_WORD = /^(?:Pricing|Prices?|Plans?|FAQs?|Help|Support|Docs|Documentation|Guide|Overview|Features?|Notes?|Team|Customers?|Users?|Admins?|Brochure|Website|Blog|News|Updates?|Release|Summit|Conference|Webinar|Event|Fact|Sheet|Terms|Policy|Partner|Partners|Sales|Product|Is|Has|Now|Will|Can|Does|And|Or|For|With|In|On|At|By|From|To|The|A|An|Standard|Monthly|Annual|Subscription|Billing|Limits?|Dates?|Service|Onboarding|Training|Community|Account|Accounts|Security|Status|API|App|Editions?|Tiers?|Add-?ons?|Version|Changelog|Roadmap|Comparison|Quick|Getting|Welcome|Introduction|Email|Launch|Announcement|Datasheet|Battlecard|Playbook|Deck|One-?pager|Reference|Center|Centre|Article|Knowledge|Base|Cost|Costs|Price|Offers?|Starts?|Includes?|Customers|Members?|Membership|Review|Reviews|Demo|Trial|Free|Paid|Was|Were|Are|Had|Have|Used|Lets|Gives|Makes|Helps|Offers|Comes|Runs|Works|Supports)$/;

export function findProducts(text: string, lexicon: Lexicon): Mention[] {
  const mentions: Mention[] = [];
  for (const product of lexicon.products) {
    const pattern = phraseRegExp(product, "gi");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      // "Acme Desk Pro" is not "Acme Desk": a further capitalised word that is not a plan or an ordinary heading word names another product.
      const more = /^\s+([A-Z][A-Za-z0-9]*[a-z0-9][A-Za-z0-9]*|[A-Z]{1,2}\d*)\b/.exec(text.slice(match.index + match[0].length));
      const longer = more ? `${match[0]}${more[0]}` : "";
      const other = !!more && !NOT_A_PRODUCT_WORD.test(more[1]) && !lexicon.plans.some((plan) => plan.toLowerCase().split(/\s+/)[0] === more[1].toLowerCase()) && !lexicon.events.some((event) => event.subject.toLowerCase().includes(longer.toLowerCase()));
      if (other) mentions.push({ start: match.index, end: match.index + longer.length, name: longer, known: false });
      else mentions.push({ start: match.index, end: match.index + match[0].length, name: product, known: true });
    }
  }
  const eventNames = lexicon.events.map((event) => event.subject.toLowerCase());
  for (const brand of new Set(lexicon.products.map((product) => product.split(/\s+/)[0]).filter((word) => word.length > 2))) {
    const pattern = new RegExp(`\\b${brand}\\s+([A-Z][A-Za-z0-9]+)`, "g");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
      const name = match[0];
      const lower = name.toLowerCase();
      if (lexicon.products.some((product) => product.toLowerCase() === lower)) continue;
      if (eventNames.some((event) => event.includes(lower))) continue;
      const rest = text.slice(match.index + brand.length).trimStart().toLowerCase();
      if (lexicon.plans.some((plan) => rest.startsWith(plan.toLowerCase()))) continue;
      mentions.push({ start: match.index, end: match.index + name.length, name, known: false });
    }
  }
  // "RouteLoop's Starter tier": an approved plan name owned by some other company's product.
  const brands = new Set(lexicon.products.flatMap((product) => product.toLowerCase().split(/\s+/)));
  for (const plan of lexicon.plans) {
    const owned = new RegExp(`\\b([A-Z][A-Za-z0-9]+)['’]s\\s+${plan.split(/\s+/).join("\\s+")}\\b`, "g");
    let match: RegExpExecArray | null;
    while ((match = owned.exec(text))) {
      if (brands.has(match[1].toLowerCase())) continue;
      mentions.push({ start: match.index, end: match.index + match[1].length, name: match[1], known: false });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

function distinct(mentions: Mention[]): Mention[] {
  const seen = new Map<string, Mention>();
  for (const mention of mentions) seen.set(mention.name, mention);
  return [...seen.values()];
}

export interface ScopeContext {
  statement: Statement;
  lexicon: Lexicon;
  documentProduct: string | null;
  plans: Mention[];
  products: Mention[];
  /** The whole text around the statement when it is short enough to be about one thing (a poster, an invitation); otherwise empty. */
  shortText: string;
}

export const SHORT_TEXT = 700;

export function scopeContext(statement: Statement, lexicon: Lexicon, documentProduct: string | null, documentText = ""): ScopeContext {
  const shortText = documentText && documentText.length <= SHORT_TEXT ? documentText : statement.page.text.length <= SHORT_TEXT ? statement.page.text : "";
  return { statement, lexicon, documentProduct, shortText, plans: findPlans(statement.text, lexicon), products: findProducts(statement.text, lexicon) };
}

/**
 * Which plan a value belongs to. Looks, in order, at the statement itself,
 * earlier sentences of the same paragraph, the nearest sub-heading and the
 * section heading. Returns null when none of them names exactly one plan.
 */
export function resolvePlan(
  context: ScopeContext,
  value: Span,
  previousValueEnd: number,
  nextValueStart: number,
  firstValueStart: number,
): { plan: Mention | null; note: string } {
  const { statement, lexicon } = context;
  const local = (span: Span) => ({ start: span.start - statement.start, end: span.end - statement.start });
  const at = local(value);
  if (context.plans.length) {
    const planBeforeFirst = context.plans.some((plan) => plan.end <= firstValueStart - statement.start);
    let chosen: Mention | undefined;
    if (planBeforeFirst) {
      const between = context.plans.filter((plan) => plan.start >= previousValueEnd - statement.start && plan.end <= at.start);
      chosen = between[between.length - 1] ?? context.plans.filter((plan) => plan.end <= at.start).pop();
    }
    chosen ??= context.plans.find((plan) => plan.start >= at.end && plan.start < nextValueStart - statement.start) ?? context.plans.find((plan) => plan.start >= at.end);
    chosen ??= context.plans[context.plans.length - 1];
    return { plan: chosen, note: `plan “${chosen.name}” named in the statement` };
  }
  const layers: Array<[string, string]> = [
    [statement.prior, "earlier in the same paragraph"],
    [statement.subheading, "in the sub-heading above"],
    [statement.heading.split(" > ").pop() ?? "", "in the section heading"],
  ];
  for (const [text, where] of layers) {
    if (!text) continue;
    const found = findPlans(text, lexicon);
    if (!found.length) continue;
    // In running text the most recent mention governs; a heading must name one plan only.
    if (where.startsWith("earlier")) return { plan: found[found.length - 1], note: `plan “${found[found.length - 1].name}” named ${where}` };
    const unique = distinct(found);
    if (unique.length === 1) return { plan: unique[0], note: `plan “${unique[0].name}” named ${where}` };
    return { plan: null, note: "more than one plan is named in the heading and none in the statement" };
  }
  return { plan: null, note: "no plan is named in the statement, its paragraph or its headings" };
}

/** Which product a statement is about, using the same order of precedence as plans, then the document as a whole. */
export function resolveProduct(context: ScopeContext, value: Span): { product: Mention | null; note: string } {
  const { statement, lexicon } = context;
  const at = value.start - statement.start;
  if (context.products.length) {
    const before = context.products.filter((product) => product.end <= at).pop();
    const chosen = before ?? context.products[0];
    return { product: chosen, note: `product “${chosen.name}” named in the statement` };
  }
  const layers: Array<[string, string]> = [
    [statement.prior, "earlier in the same paragraph"],
    [statement.subheading, "in the sub-heading above"],
    [statement.heading, "in the section heading"],
  ];
  for (const [text, where] of layers) {
    const found = text ? findProducts(text, lexicon) : [];
    if (found.length) return { product: found[found.length - 1], note: `product “${found[found.length - 1].name}” named ${where}` };
  }
  if (context.documentProduct) {
    return { product: { start: 0, end: 0, name: context.documentProduct, known: true }, note: `the document is about “${context.documentProduct}”` };
  }
  return { product: null, note: "no product is named" };
}
