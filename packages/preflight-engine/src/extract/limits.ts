import { NUMBER_WORDS, parseNumberWords } from "../text";
import type { Claim, ScopeContext } from "./model";
import { resolvePlan, resolveProduct } from "./model";

const UNITS: Array<[RegExp, string, string]> = [
  [/^(?:users?|seats?|logins?|agents?|team members?|members?|licen[cs]es?)$/i, "user", "User limit"],
  [/^(?:GB|TB|MB)$/i, "storage", "Storage limit"],
  [/^API (?:calls?|requests?)$/i, "api call", "API call limit"],
  [/^inbox(?:es)?$/i, "inbox", "Inbox limit"],
  [/^contacts?$/i, "contact", "Contact limit"],
  [/^messages?$/i, "message", "Message limit"],
  [/^workspaces?$/i, "workspace", "Workspace limit"],
  [/^projects?$/i, "project", "Project limit"],
  [/^integrations?$/i, "integration", "Integration limit"],
  [/^automations?$/i, "automation", "Automation limit"],
];

const BUILTIN_UNITS = "GB|TB|MB|(?:staff )?(?:users?|seats?|logins?)|agents?|team members?|members?|licen[cs]es?|API (?:calls?|requests?)|inbox(?:es)?|contacts?|messages?|workspaces?|projects?|integrations?|automations?";
const NUMBER = `unlimited(?: number of)?|\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?|${NUMBER_WORDS}`;
// A number of users is only a plan limit when the sentence says so.
const LIMIT_CUE = /\b(?:up to|limit(?:ed)? (?:to|of)|limits?|maximum|max\.?|includes?|included|including|comes? with|covers?|allowance|quota|cap(?:ped)? (?:at|of)|unlimited|no more than|at most|tops? out at)\b/i;
// Looser wording, accepted only when an approved plan is named in the same statement.
const PLAN_CUE = /\b(?:gets?|ha(?:s|ve)|handles?|allows?|gives? you|can (?:book|map|track|add|have|use|invite|connect)|track)\b|:|\s\|\s/i;
// "The average Grower farm maps 2,300 acres" describes usage, not a limit.
const USAGE = /\b(?:average|typical(?:ly)?|most|about|around|roughly|approximately|median|usually|on average|nearly|over|more than)\b/i;
const NOT_A_UNIT = /^(?:hours?|days?|minutes?|months?|years?|weeks?|business (?:hours?|days?)|percent|times?|plans?|things?|ways?|steps?|reasons?|people|customers?|of .*)$/i;

/** "guest passes" → "guest pass", "vehicles" → "vehicle". */
export function singular(phrase: string): string {
  return phrase.toLowerCase().replace(/(ss|x|ch|sh)es$/, "$1").replace(/ies$/, "y").replace(/([^s])s$/, "$1");
}

export function plural(phrase: string): string {
  if (/(?:ss|x|ch|sh)$/.test(phrase)) return `${phrase}es`;
  if (/[^aeiou]y$/.test(phrase)) return `${phrase.slice(0, -1)}ies`;
  return `${phrase}s`;
}

function unitOf(text: string): { kind: string; attribute: string } {
  const last = text.trim().split(/\s+/).pop()!;
  const builtin = UNITS.find(([pattern]) => pattern.test(text.trim())) ?? UNITS.find(([pattern]) => pattern.test(last));
  if (builtin) return { kind: builtin[1], attribute: builtin[2] };
  const kind = singular(text.trim().replace(/\s+/g, " "));
  return { kind, attribute: `${kind[0].toUpperCase()}${kind.slice(1)} limit` };
}

const STORAGE_GB: Record<string, number> = { MB: 0.001, GB: 1, TB: 1000 };

export function formatLimit(value: number | string, unitKind: string, like?: string): string {
  if (value === "unlimited") return "unlimited";
  const amount = Number(value);
  if (unitKind === "storage") {
    const wantsTb = like ? /TB/i.test(like) : amount >= 1000;
    if (wantsTb && amount >= 1000) return `${amount / 1000} TB`;
    return `${amount.toLocaleString("en-US")} GB`;
  }
  return amount.toLocaleString("en-US");
}

export function extractLimits(context: ScopeContext): Claim[] {
  const { statement, lexicon } = context;
  const text = statement.text;
  const namesPlan = context.plans.some((plan) => plan.known);
  if (!LIMIT_CUE.test(text) && !(namesPlan && PLAN_CUE.test(text)) && !/\bno (?:limit|cap|maximum) on\b/i.test(text)) return [];

  // Units: the built-in ones, those the approved facts name, and (when drafting facts) any plain noun phrase.
  const custom = lexicon.limitUnits.filter((kind) => !UNITS.some(([, known]) => known === kind)).map((kind) => `${kind.split(" ").join("\\s+")}(?:e?s)?|${plural(kind).split(" ").join("\\s+")}`);
  const open = lexicon.draft ? "|(?:[a-z][a-z-]+\\s){0,2}[a-z][a-z-]+?(?=\\s+(?:per|a|each|every|of|and|for|on|in|to)\\b|\\s*[.,;:)]|\\s*$)" : "";
  const units = [BUILTIN_UNITS, ...custom].join("|") + open;
  const quantity = new RegExp(`\\b(${NUMBER})(\\s?[kK]\\b)?\\s?(${units})(?![A-Za-z])`, "gi");
  const noLimit = new RegExp(`\\bno (?:limit|cap|maximum) on (?:the number of )?(${units})(?![A-Za-z])`, "gi");

  const found: Array<{ start: number; end: number; numberEnd: number; value: number | string; kind: string; attribute: string; unitText: string; text: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = quantity.exec(text))) {
    if (NOT_A_UNIT.test(match[3].trim())) continue;
    const unit = unitOf(match[3]);
    const before = text.slice(0, match.index);
    // "$19 per user", "for 5 users or more": a quantity right after "per" is a rate, not a limit.
    if (/\b(?:per|each|every)\s+$/i.test(before)) continue;
    if (USAGE.test(before.slice(Math.max(0, before.search(/[^.;]*$/))))) continue;
    let value: number | string;
    if (/unlimited/i.test(match[1])) value = "unlimited";
    else {
      const amount = /^\d/.test(match[1]) ? Number(match[1].replace(/,/g, "")) : parseNumberWords(match[1]);
      if (amount === null) continue;
      value = amount * (match[2] ? 1000 : 1);
      if (unit.kind === "storage") value = value * STORAGE_GB[match[3].toUpperCase()];
    }
    const numberEnd = match.index + match[1].length + (match[2]?.length ?? 0);
    found.push({ start: match.index, end: match.index + match[0].length, numberEnd, value, kind: unit.kind, attribute: unit.attribute, unitText: match[3], text: match[0] });
  }
  while ((match = noLimit.exec(text))) {
    const unit = unitOf(match[1]);
    if (found.some((other) => match!.index < other.end && other.start < match!.index + match![0].length)) continue;
    found.push({ start: match.index, end: match.index + match[0].length, numberEnd: match.index + match[0].length, value: "unlimited", kind: unit.kind, attribute: unit.attribute, unitText: match[1], text: match[0] });
  }
  found.sort((a, b) => a.start - b.start);

  return found.map((quantity, index) => {
    const absolute = { start: statement.start + quantity.start, end: statement.start + quantity.end };
    const previousEnd = statement.start + (index ? found[index - 1].end : 0);
    const nextStart = statement.start + (index + 1 < found.length ? found[index + 1].start : text.length);
    const plan = resolvePlan(context, absolute, previousEnd, nextStart, statement.start + found[0].start);
    const product = resolveProduct(context, absolute);
    const per = /^\s*(?:per|\/|a|each|every)\s*(month|year)/i.exec(text.slice(quantity.end, quantity.end + 16));
    const isStorage = quantity.kind === "storage";
    return {
      category: "limit" as const,
      key: `limit:${quantity.kind}`,
      subject: null,
      attribute: quantity.attribute,
      value: quantity.value,
      unit: isStorage ? "GB" : quantity.kind,
      valueText: quantity.text,
      // Storage is rewritten with its unit ("200 GB" → "100 GB"); counts keep their own noun.
      valueSpan: isStorage ? absolute : { start: absolute.start, end: statement.start + quantity.numberEnd },
      // "no limit on users" has no number to swap, so no rewrite is offered for it.
      rewrite: quantity.numberEnd === quantity.end && !isStorage ? null : (fact) => (typeof fact.value === "boolean" ? null : formatLimit(fact.value, quantity.kind, quantity.unitText)),
      page: statement.page.number,
      statement: { start: statement.start, end: statement.end },
      scope: { product: product.product?.name ?? null, plan: plan.plan?.name ?? null, ...(per ? { per: per[1].toLowerCase() as "month" | "year" } : {}) },
      otherProduct: !!product.product && !product.product.known,
      unknownPlan: !!plan.plan && !plan.plan.known,
      scopeNotes: [plan.note, product.note],
      temporal: "current" as const,
      temporalNote: null,
      startingFrom: false,
      implied: false,
      factIds: [],
      aliases: [],
    };
  });
}
