import type { ApprovedFact } from "../types";
import { findDates, type Span } from "../text";
import type { Claim, ScopeContext } from "./model";
import { resolvePlan, resolveProduct } from "./model";

const CURRENCY: Record<string, string> = { CA$: "CAD", AU$: "AUD", dollars: "USD", dollar: "USD", euros: "EUR", euro: "EUR", pounds: "GBP", pound: "GBP", $: "USD", US$: "USD", USD: "USD", "€": "EUR", EUR: "EUR", "£": "GBP", GBP: "GBP", "₹": "INR", INR: "INR", A$: "AUD", AUD: "AUD", C$: "CAD", CAD: "CAD" };
const SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", INR: "₹", AUD: "A$", CAD: "C$" };

const MONEY = /(US\$|CA\$|AU\$|A\$|C\$|\$|€|£|₹|\b(?:USD|EUR|GBP|INR|AUD|CAD)\s?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d%])|\b(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(USD|EUR|GBP|INR|AUD|CAD|dollars?|euros?|pounds?)\b/gi;

const PRICE_CUE = /\b(?:costs?|pric(?:e|es|ed|ing)|plans?|tiers?|billed|billing|subscription|fees?|pays?|paid|charged?|starts? at|per (?:user|seat|agent|member|month|year))\b|\/\s?(?:mo|month|yr|year|user|seat)\b/i;
// Money that is being saved, refunded, discounted or given as an illustration is not a list price.
const NOT_A_PRICE_NEAR = /\b(?:sav(?:e|ed|es|ing|ings)|discounts?(?: of)?|credits?(?: of)?|refund(?:s|ed)?(?: of)?|rebates?(?: of)?|bonus(?: of)?|margin(?: of)?|commission(?: of)?|revenue(?: of)?|budget(?: of)?|raised|worth|penalt(?:y|ies)(?: of)?|overage(?: of)?)\s+(?:of\s+)?(?:up to |over |about |around |nearly |more than |an? (?:extra|additional) )?$/i;
const NOT_A_PRICE_STATEMENT = /\b(?:prorat\w+|pro-rat\w+|for example|for instance|e\.g\.|one-time|one-off|set-?up fee|implementation fee|onboarding fee)\b/i;

// A price that only applies under a discount, promotion or special programme is not the standard price.
const DISCOUNT =
  /\b(?:discount(?:s|ed)?|promo(?:s|tion|tions|tional)?|coupons?|vouchers?|code [A-Z0-9]{3,}|on sale|sale price|special (?:offer|price|rate)|limited[- ]time|introductory|intro (?:price|offer|rate)|launch (?:offer|price)|early[- ](?:adopter|bird)|students?|education(?:al)?|academic|non-?profits?|charit(?:y|ies)|startups?|first (?:\w+ )?(?:months?|year|quarter)|\d+\s?% off|half[- ]price|black friday|cyber monday|referral|loyalty|bundle(?:d)? (?:price|deal)|deal|grandfathered|legacy customers?|partner rate|reseller|wholesale|volume pricing|bulk)\b/i;
const STANDARD_PRICE = /\b(?:regular|standard|normal|list|full|usual)(?: price| rate)?(?: is| of|:)?\s*$/i;
const CLAUSE_BREAK = /;|\s[—–]\s|,\s+(?:but|while|whereas|and)\s|\.\s/g;

/** The clause a value sits in: the text between the nearest clause breaks around it. */
function clauseAround(text: string, start: number, end: number): string {
  let from = 0;
  let to = text.length;
  CLAUSE_BREAK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CLAUSE_BREAK.exec(text))) {
    if (match.index + match[0].length <= start) from = match.index + match[0].length;
    else if (match.index >= end) {
      to = match.index;
      break;
    }
  }
  return text.slice(from, to);
}

const PER_UNIT = /(?:\bper|\/|\ba|\beach|\bfor each)\s*(?!month|mo\b|year|yr\b|annum|day|week|quarter|few|lot|bit|great|good|little|new|single|whole)([a-z]{3,})\b/i;
const PER_PERIOD = /(?:\bper|\/|\ba|\beach|\bevery)\s*(month|mo|year|yr|annum)\b|^\s*(monthly|yearly|annually)\b/i;
const USER_WORDS = /^(?:user|seat|agent|member|licen[cs]e|person|head|login)s?$/i;
const COMMITMENT = /\b(?:billed|paid|pay|paying|charged|invoiced)\s+(monthly|annually|yearly)\b|\b(annual|yearly|monthly|month-to-month)\s+(?:billing|plan|contract|commitment|subscription|term)\b/gi;

const HISTORICAL = /\b(?:was|were|used to|previously|formerly|originally|initially|old price|prior to|before|until|up from|increased from|raised from|rose from|changed from|down from|no longer|at launch|launched)\b/gi;
const CURRENT = /\b(?:now|currently|today|raised to|increased to|rose to|changed to|new price)\b/gi;

function lastIndex(pattern: RegExp, text: string): number {
  pattern.lastIndex = 0;
  let last = -1;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) last = match.index;
  return last;
}

function commitmentIn(text: string): Array<"monthly" | "annual"> {
  const found: Array<"monthly" | "annual"> = [];
  COMMITMENT.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COMMITMENT.exec(text))) {
    const word = (match[1] ?? match[2]).toLowerCase();
    found.push(word.startsWith("month") ? "monthly" : "annual");
  }
  return found;
}

export function formatMoney(amount: number, currency: string, like?: string): string {
  const decimals = Number.isInteger(amount) ? 0 : 2;
  const number = amount.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const useCode = like ? /^[A-Z]{3}/.test(like.trim()) || /[A-Z]{3}$/.test(like.trim()) : false;
  if (useCode && like) return /^[A-Z]{3}/.test(like.trim()) ? `${currency} ${number}` : `${number} ${currency}`;
  return `${SYMBOL[currency] ?? `${currency} `}${number}`;
}

interface Money extends Span {
  text: string;
  amount: number;
  currency: string;
}

export function findMoney(text: string): Money[] {
  const found: Money[] = [];
  MONEY.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MONEY.exec(text))) {
    const raw = (match[1] ?? match[4]).trim();
    const symbol = CURRENCY[raw] ? raw : CURRENCY[raw.toUpperCase()] ? raw.toUpperCase() : raw.toLowerCase();
    const amount = Number((match[2] ?? match[3]).replace(/,/g, ""));
    if (!Number.isFinite(amount)) continue;
    found.push({ start: match.index, end: match.index + match[0].length, text: match[0], amount, currency: CURRENCY[symbol] ?? symbol });
  }
  return found;
}

/**
 * The amount a fact implies for a claim quoted per month or per year
 * (a yearly figure is twelve monthly ones). Whether the billing periods are
 * compatible is decided separately, before amounts are compared.
 */
export function amountFor(fact: ApprovedFact, per: "month" | "year" | undefined): number | null {
  if (typeof fact.value !== "number") return null;
  const factPer = fact.scope.per ?? "month";
  if (!per || per === factPer) return fact.value;
  return per === "year" ? fact.value * 12 : fact.value / 12;
}

export function extractPrices(context: ScopeContext, asOf: string): Claim[] {
  const { statement } = context;
  const text = statement.text;
  const money = findMoney(text);
  if (!money.length) return [];
  if (NOT_A_PRICE_STATEMENT.test(text)) return [];
  const cueText = `${text} ${statement.page.annotations?.length ? "plan" : ""}`;
  // A price needs pricing words, or an approved plan named right there with it.
  if (!PRICE_CUE.test(cueText) && !context.plans.some((plan) => plan.known)) return [];

  const dates = findDates(text);
  const statementCommitments = [...new Set(commitmentIn(text))];
  const claims: Claim[] = [];
  let previousWasFrom = false;

  money.forEach((value, index) => {
    const previousEnd = index ? money[index - 1].end : 0;
    const nextStart = index + 1 < money.length ? money[index + 1].start : text.length;
    const before = text.slice(previousEnd, value.start);
    const after = text.slice(value.end, nextStart);
    if (NOT_A_PRICE_NEAR.test(before)) return;
    if (DISCOUNT.test(clauseAround(text, value.start, value.end)) && !STANDARD_PRICE.test(before)) {
      // "The regular price of the Team plan is $30, discounted to $15 for students": $30 is the standard price, $15 is not.
      const lead = text.slice(0, value.start);
      const named = [...lead.matchAll(/\b(?:regular|standard|normal|list|full|usual) (?:price|rate)\b/gi)].pop();
      if (!named || previousEnd > named.index! || DISCOUNT.test(lead.slice(named.index!))) return;
    }

    const absolute = { start: statement.start + value.start, end: statement.start + value.end };
    const notes: string[] = [];

    // Billing period: stated next to the value, in its table column, or once for the whole statement.
    const cell = statement.page.annotations?.find((entry) => absolute.start >= entry.start && absolute.end <= entry.end);
    // Prefer wording in the value's own clause: "(billed annually) is $25 …; billed monthly it is $30".
    const clause = /;|\s[—–]\s/;
    let billing = commitmentIn(after.split(clause)[0])[0] ?? commitmentIn(before.split(clause).pop()!).pop() ?? commitmentIn(after)[0] ?? commitmentIn(before).pop();
    if (billing) notes.push(`${billing} billing stated next to the price`);
    if (!billing && cell) {
      billing = commitmentIn(cell.context)[0] ?? (/\b(?:monthly|per month|a month)\b/i.test(cell.context) ? "monthly" : /\b(?:annual(?:ly)?|yearly|per year|a year)\b/i.test(cell.context) ? "annual" : undefined);
      if (billing) notes.push(`${billing} billing from the column heading “${cell.context}”`);
    }
    if (!billing && statementCommitments.length === 1) {
      billing = statementCommitments[0];
      notes.push(`${billing} billing stated in the sentence`);
    }

    const window = after.slice(0, 90).replace(COMMITMENT, " ");
    const unitMatch = PER_UNIT.exec(window);
    let periodMatch = PER_PERIOD.exec(window);
    if (!periodMatch) {
      // "Starter is $19, Growth is $49 and Scale is $79 per user per month": the period is shared.
      const tail = text.slice(money[money.length - 1].end).replace(COMMITMENT, " ");
      if (index < money.length - 1 && !/[.;]/.test(text.slice(value.end, money[money.length - 1].end))) periodMatch = PER_PERIOD.exec(tail);
    }
    const periodWord = periodMatch ? (periodMatch[1] ?? periodMatch[2]) : cell && /\b(?:per|a) (month|year)\b/i.exec(cell.context)?.[1];
    const per = periodWord ? (/^mo/i.test(periodWord) ? "month" : "year") : undefined;

    // Past, present or future?
    let temporal: Claim["temporal"] = "current";
    let temporalNote: string | null = null;
    let from: string | undefined;
    let until: string | undefined;
    const lead = index === 0 ? text.slice(0, value.start) : before;
    const fromTo = /\bfrom\s*$/i.test(before) && /^\s*(?:to|→|->)\s*(?:US\$|\$|€|£|₹|[A-Z]{3})/.test(text.slice(value.end));
    const historicalAt = lastIndex(HISTORICAL, lead);
    const currentAt = lastIndex(CURRENT, lead);
    if (fromTo) {
      temporal = "historical";
      temporalNote = "the earlier amount in a “from … to …” change";
    } else if (previousWasFrom) {
      temporal = "current";
    } else if (historicalAt > currentAt) {
      HISTORICAL.lastIndex = historicalAt;
      temporal = "historical";
      temporalNote = `the wording “${HISTORICAL.exec(lead)?.[0]}”`;
    }
    previousWasFrom = fromTo;
    for (const date of dates) {
      if (!date.hasYear || date.start < previousEnd || date.start >= nextStart) continue;
      const cue = text.slice(Math.max(0, date.start - 22), date.start).toLowerCase();
      const start = date.value.split("/")[0];
      if (/\b(?:from|starting|effective|as of|beginning)\s+$/.test(cue)) {
        from = start;
        if (start > asOf && temporal === "current") {
          temporal = "future";
          temporalNote = `takes effect on ${date.text}, after ${asOf}`;
        }
      }
      if (/\b(?:until|before|through|up to|prior to)\s+$/.test(cue) && start <= asOf) {
        temporal = "historical";
        temporalNote = `it applied until ${date.text}`;
        until = start;
      }
    }

    const startingFrom = !fromTo && /\b(?:from|starting at|starting from|starts at|start at|as low as)\s*$/i.test(before);

    const plan = resolvePlan(context, absolute, statement.start + previousEnd, statement.start + nextStart, statement.start + money[0].start);
    const product = resolveProduct(context, absolute);
    notes.unshift(plan.note, product.note);

    claims.push({
      category: "pricing",
      key: "price",
      subject: null,
      attribute: "Price",
      value: value.amount,
      unit: value.currency,
      valueText: value.text,
      valueSpan: absolute,
      rewrite: (fact) => {
        const amount = amountFor(fact, per);
        return amount === null ? null : formatMoney(amount, value.currency, value.text);
      },
      page: statement.page.number,
      statement: { start: statement.start, end: statement.end },
      scope: {
        product: product.product?.name ?? null,
        plan: plan.plan?.name ?? null,
        currency: value.currency,
        ...(billing ? { billingPeriod: billing } : {}),
        ...(per ? { per } : {}),
        ...(unitMatch ? { perUnit: USER_WORDS.test(unitMatch[1]) ? "user" : unitMatch[1].toLowerCase() } : {}),
      },
      otherProduct: !!product.product && !product.product.known,
      unknownPlan: !!plan.plan && !plan.plan.known,
      scopeNotes: notes,
      temporal,
      temporalNote,
      ...(from ? { from } : {}),
      ...(until ? { until } : {}),
      startingFrom,
      implied: false,
      factIds: [],
      aliases: [],
    });
  });
  return claims;
}
