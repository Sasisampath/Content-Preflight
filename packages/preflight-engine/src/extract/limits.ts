import type { Claim, ScopeContext } from "./model";
import { resolvePlan, resolveProduct } from "./model";

const UNITS: Array<[RegExp, string, string]> = [
  [/^(?:users?|seats?|agents?|team members?|members?|licen[cs]es?)$/i, "user", "User limit"],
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

const QUANTITY = /\b(unlimited|\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?[kK]\b)?\s?(GB|TB|MB|users?|seats?|agents?|team members?|members?|licen[cs]es?|API (?:calls?|requests?)|inbox(?:es)?|contacts?|messages?|workspaces?|projects?|integrations?|automations?)\b/gi;
// A number of users is only a plan limit when the sentence says so.
const LIMIT_CUE = /\b(?:up to|limit(?:ed)? (?:to|of)|limits?|maximum|max\.?|includes?|included|including|comes? with|allowance|quota|cap(?:ped)? (?:at|of)|unlimited|no more than|at most)\b/i;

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
  const { statement } = context;
  const text = statement.text;
  if (!LIMIT_CUE.test(text)) return [];
  const found: Array<{ start: number; end: number; numberEnd: number; value: number | string; kind: string; attribute: string; unitText: string; text: string }> = [];
  QUANTITY.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = QUANTITY.exec(text))) {
    const unit = UNITS.find(([pattern]) => pattern.test(match![3]));
    if (!unit) continue;
    // "$19 per user", "for 5 users or more": a quantity right after "per" is a rate, not a limit.
    if (/\b(?:per|each|every)\s+$/i.test(text.slice(0, match.index))) continue;
    let value: number | string;
    if (/unlimited/i.test(match[1])) value = "unlimited";
    else {
      value = Number(match[1].replace(/,/g, "")) * (match[2] ? 1000 : 1);
      if (unit[1] === "storage") value = value * STORAGE_GB[match[3].toUpperCase()];
    }
    const numberEnd = match.index + match[1].length + (match[2]?.length ?? 0);
    found.push({ start: match.index, end: match.index + match[0].length, numberEnd, value, kind: unit[1], attribute: unit[2], unitText: match[3], text: match[0] });
  }

  return found.map((quantity, index) => {
    const absolute = { start: statement.start + quantity.start, end: statement.start + quantity.end };
    const previousEnd = statement.start + (index ? found[index - 1].end : 0);
    const nextStart = statement.start + (index + 1 < found.length ? found[index + 1].start : text.length);
    const plan = resolvePlan(context, absolute, previousEnd, nextStart, statement.start + found[0].start);
    const product = resolveProduct(context, absolute);
    const per = /^\s*(?:per|\/|a|each)\s*(month|year)/i.exec(text.slice(quantity.end, quantity.end + 14));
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
      rewrite: (fact) => (typeof fact.value === "boolean" ? null : formatLimit(fact.value, quantity.kind, quantity.unitText)),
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
