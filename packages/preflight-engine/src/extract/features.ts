import { phraseRegExp } from "../text";
import type { Claim, FeatureEntry, Lexicon, ScopeContext } from "./model";
import { featureAliases, featureKey, findPlans, resolvePlan, resolveProduct } from "./model";

const AVAILABILITY = /\b(?:available|unavailable|included|includes?|offered|supported|supports?|comes? with|have access|has access|only|exclusive(?:ly)?|part of|works? (?:on|with|in))\b/i;
const NEGATION = /\b(?:not|isn['’]t|aren['’]t|no longer|never|without|excluded|excludes|unavailable|doesn['’]t|does not|don['’]t|do not|won['’]t|cannot|can['’]t|lacks?|missing)\b/i;
// "Team customers get custom roles": a plan in front of a possession verb, the feature after it.
const POSSESSION = /\b(?:gets?|receives?|ha(?:s|ve)|unlocks?|can use|enjoys?|benefits? from)\b/i;
// "Custom roles are standard on Business": the feature first, then the plan.
const BELONGS = /\b(?:(?:is|are|comes?) (?:standard|built in|built-in|bundled) (?:on|in|into|with)|(?:is|are) part of|ships? with)\b/i;
// Anything short of a plain statement that the plan has the feature today.
const HEDGE = /\b(?:will|soon|coming|planned|roadmap|beta|preview|pilot|waitlist|on request|ask|add-?ons?|extra|additional (?:cost|fee|charge)|surcharge|upgrad\w+|if|when|once|unless|trial|demo|may|might|could|should|would|want|need|request(?:ed|s)?|option(?:al|ally)?|purchas\w+|bu(?:y|ys|ying)|for an? )\b/i;
const ONLY = /\b(?:only|exclusive(?:ly)?(?: to)?|solely)\b/i;
const ALL_PLANS = /\b(?:all|every|any|each)\s+(?:of (?:the|our)\s+)?(?:paid\s+)?(?:plans?|tiers?|editions?|memberships?|subscriptions?|packages?)\b/i;
const DISCOVER = /^(?:the\s+)?(.{2,60}?)\s+(?:is|are)\s+(?:(?:not|only|also|now|currently)\s+)?(?:available|included|offered|supported)\b/i;
const PRONOUN = /^(?:it|they|this feature|that feature|this|these)\b/i;

/** In draft mode, learn feature names from sentences such as "X is available on …". */
export function discoverFeature(text: string, lexicon: Lexicon): FeatureEntry | null {
  const match = DISCOVER.exec(text.trim());
  if (!match) return null;
  const name = match[1].trim().replace(/^(?:an?|the)\s+/i, "");
  if (PRONOUN.test(name) || /\d/.test(name) && /[$€£]/.test(name)) return null;
  if (/\b(?:pricing|price|plan|plans|support|billing|discount)\b/i.test(name)) return null;
  if (findPlans(name, lexicon).length) return null;
  return { name, aliases: featureAliases(name), key: featureKey(name) };
}

function listPlans(plans: string[]): string {
  const noun = plans.length === 1 ? "plan" : "plans";
  const names = plans.length <= 2 ? plans.join(" and ") : `${plans.slice(0, -1).join(", ")} and ${plans[plans.length - 1]}`;
  return `the ${names} ${noun}`;
}

export function extractFeatures(context: ScopeContext, lexicon: Lexicon, previousFeature: FeatureEntry | null): { claims: Claim[]; feature: FeatureEntry | null } {
  const { statement } = context;
  const text = statement.text;

  let feature: FeatureEntry | null = null;
  let featureAt = -1;
  for (const entry of lexicon.features) {
    for (const alias of entry.aliases) {
      const found = phraseRegExp(alias, "i").exec(text);
      if (found && (featureAt < 0 || found.index < featureAt)) {
        feature = entry;
        featureAt = found.index;
      }
    }
  }
  // "It is not available on the Starter plan." continues the previous sentence.
  if (!feature && previousFeature && PRONOUN.test(text.trim()) && statement.prior.trim()) {
    feature = previousFeature;
    featureAt = 0;
  }
  if (!feature) return { claims: [], feature: null };
  let impliedBy: string | null = null;
  if (!AVAILABILITY.test(text)) {
    // Implicit wording is only accepted in its plainest form, with a plan named and no hedging.
    if (HEDGE.test(text) || !context.plans.length) return { claims: [], feature };
    const possession = POSSESSION.exec(text);
    const belongs = BELONGS.exec(text);
    if (possession && context.plans.some((plan) => plan.end <= possession.index) && possession.index < featureAt) impliedBy = possession[0];
    else if (belongs && featureAt < belongs.index && context.plans.some((plan) => plan.start > belongs.index)) impliedBy = belongs[0];
    else return { claims: [], feature };
  }

  const negative = NEGATION.test(text);
  const only = !negative && ONLY.test(text);
  const allPlans = ALL_PLANS.exec(text);
  const mentioned = context.plans;
  const product = resolveProduct(context, { start: statement.start + featureAt, end: statement.start + featureAt });
  const notes = [product.note];

  // The span a correction would rewrite: the list of plans, or the words "all plans".
  let listSpan: { start: number; end: number } | null = null;
  if (allPlans) listSpan = { start: allPlans.index, end: allPlans.index + allPlans[0].length };
  else if (mentioned.length) {
    let start = mentioned[0].start;
    let end = mentioned[mentioned.length - 1].end;
    const lead = /(?:the|our)\s+$/i.exec(text.slice(0, start));
    if (lead) start -= lead[0].length;
    const tail = /^\s+(?:plans?|tiers?|editions?)\b/i.exec(text.slice(end));
    if (tail) end += tail[0].length;
    listSpan = { start, end };
  }

  let targets: Array<{ plan: string | null; known: boolean; value: boolean; implied: boolean }>;
  if (allPlans) {
    targets = lexicon.plans.map((plan) => ({ plan, known: true, value: !negative, implied: false }));
    notes.push("stated for all plans");
  } else if (mentioned.length) {
    const named = [...new Map(mentioned.map((plan) => [plan.name, plan])).values()];
    targets = named.map((plan) => ({ plan: plan.name, known: plan.known, value: !negative, implied: false }));
    notes.push(`plans named in the statement: ${named.map((plan) => plan.name).join(", ")}`);
    if (impliedBy) notes.push(`availability is implied by “${impliedBy}”, not stated outright`);
    if (only) {
      for (const plan of lexicon.plans) {
        if (!named.some((entry) => entry.name === plan)) targets.push({ plan, known: true, value: false, implied: true });
      }
      notes.push("“only” implies it is not available on the other plans");
    }
  } else {
    const at = { start: statement.start + featureAt, end: statement.start + featureAt };
    const plan = resolvePlan(context, at, statement.start, statement.end, at.start);
    targets = [{ plan: plan.plan?.name ?? null, known: plan.plan?.known ?? false, value: !negative, implied: false }];
    notes.push(plan.note);
  }

  const span = listSpan ?? { start: 0, end: text.length };
  const canRewrite = !!listSpan && !negative;
  const claims = targets.map<Claim>((target) => ({
    category: "feature",
    key: feature!.key,
    subject: feature!.name,
    attribute: feature!.name,
    value: target.value,
    unit: null,
    valueText: text.slice(span.start, span.end),
    valueSpan: { start: statement.start + span.start, end: statement.start + span.end },
    rewrite: canRewrite
      ? (_fact, all) => {
          const approved = all.filter((fact) => fact.category === "feature" && fact.key === feature!.key && fact.value === true && fact.scope.plan).map((fact) => fact.scope.plan!);
          const ordered = lexicon.plans.filter((plan) => approved.includes(plan));
          return ordered.length ? listPlans(ordered) : null;
        }
      : null,
    page: statement.page.number,
    statement: { start: statement.start, end: statement.end },
    scope: { product: product.product?.name ?? null, plan: target.plan },
    otherProduct: !!product.product && !product.product.known,
    unknownPlan: !!target.plan && !target.known,
    scopeNotes: notes,
    temporal: "current",
    temporalNote: null,
    startingFrom: false,
    implied: target.implied,
    factIds: [],
    aliases: feature!.aliases,
  }));
  return { claims, feature };
}
