import type { ApprovedFact, Citation, ClaimCategory, PreflightDocument, Status, VerificationResult, VerifyAnswerInput } from "./types";
import { findDates, formatDate, phraseRegExp, today, tokens } from "./text";
import { describeFact } from "./compare";
import { evidenceSupports } from "./facts";
import { buildLexicon, findPlans, findProducts, type Lexicon } from "./extract/model";
import { findMoney } from "./extract/pricing";
import { scan } from "./scan";

interface Question {
  category: ClaimCategory;
  key: string | null;
  plan: string | null;
  factIds: string[] | null;
  billing: "monthly" | "annual" | null;
  currency: string | null;
  critical: boolean;
  past: boolean;
  detail: string;
}

const LIMIT_NOUNS: Array<[RegExp, string]> = [
  [/\b(?:users?|seats?|agents?|team members?|people)\b/i, "limit:user"],
  [/\b(?:storage|GB|TB|gigabytes?|terabytes?)\b/i, "limit:storage"],
  [/\bAPI (?:calls?|requests?)\b/i, "limit:api call"],
  [/\binbox(?:es)?\b/i, "limit:inbox"],
  [/\bcontacts?\b/i, "limit:contact"],
  [/\bworkspaces?\b/i, "limit:workspace"],
];

/** Work out what is being asked, using only fixed patterns and the names in the approved facts. */
function interpret(question: string, lexicon: Lexicon, facts: ApprovedFact[]): Question | null {
  const plans = findPlans(question, lexicon);
  const base = {
    plan: plans[0]?.name ?? null,
    factIds: null,
    billing: /\b(?:annual(?:ly)?|yearly|per year|a year)\b/i.test(question) ? ("annual" as const) : /\b(?:monthly billing|billed monthly|month[- ]to[- ]month)\b/i.test(question) ? ("monthly" as const) : null,
    currency: /€|\beur(?:os?)?\b/i.test(question) ? "EUR" : /£|\bgbp\b|\bpounds?\b/i.test(question) ? "GBP" : /\$|\busd\b|\bdollars?\b/i.test(question) ? "USD" : null,
    critical: /\b(?:critical|urgent|P1|outage|sev(?:erity)?[- ]?1)\b/i.test(question),
    past: /\b(?:used to|previously|formerly|old price|before|did .{1,40} cost|was the price|historical(?:ly)?|last year)\b/i.test(question),
  };

  for (const feature of lexicon.features) {
    if (feature.aliases.some((alias) => phraseRegExp(alias, "i").test(question))) {
      return { ...base, category: "feature", key: feature.key, detail: `availability of ${feature.name}` };
    }
  }

  const own = new Set(tokens(question));
  // "What time does X start?", "When do doors open for X?"
  if (/\b(?:what time|at what time|start time|end time|finish time|doors?|gates?|how late|what hour)\b/i.test(question)) {
    const named = lexicon.timeEvents.filter((event) => {
      const words = event.tokens.filter((token) => !/^\d/.test(token));
      const rivalYear = [...own].some((token) => /^(?:19|20)\d{2}$/.test(token) && !event.tokens.includes(token));
      return words.length > 0 && words.every((token) => own.has(token)) && !rivalYear;
    });
    if (named.length === 1) {
      const key = /\b(?:doors?|gates?)\b/i.test(question) ? "time:doors" : /\b(?:end|ends|finish|finishes|over|close|closes|how late|until)\b/i.test(question) ? "time:end" : "time:start";
      const ids = facts.filter((fact) => fact.category === "time" && fact.key === key && fact.subject.toLowerCase() === named[0].subject.toLowerCase()).map((fact) => fact.id);
      const what = key === "time:doors" ? "doors-open time" : key === "time:end" ? "end time" : "start time";
      return { ...base, plan: null, category: "time", key, factIds: ids, detail: `${what} of ${named[0].subject}` };
    }
  }
  const events = lexicon.events.filter((event) => {
    const words = event.tokens.filter((token) => !/^\d/.test(token));
    const years = event.tokens.filter((token) => /^(?:19|20)\d{2}$/.test(token));
    const rivalYear = [...own].some((token) => /^(?:19|20)\d{2}$/.test(token) && !years.includes(token));
    return words.length > 0 && words.every((token) => own.has(token)) && !rivalYear;
  });
  if (events.length) {
    const most = Math.max(...events.map((event) => event.tokens.length));
    const chosen = events.filter((event) => event.tokens.length === most);
    return { ...base, category: "date", key: null, factIds: chosen.map((event) => event.factId!).filter(Boolean), detail: `date of ${chosen.map((event) => event.subject).join(" / ")}` };
  }

  if (/\b(?:first response|response times?|respond|reply|replies|how (?:quickly|fast|soon|long)\b.{0,40}\b(?:support|answer|hear|response)|support sla)\b/i.test(question)) {
    return { ...base, category: "support", key: "support:first_response", detail: "support first response time" };
  }
  const limit = LIMIT_NOUNS.find(([pattern, key]) => pattern.test(question) && facts.some((fact) => fact.key === key));
  if (limit && /\b(?:how many|how much|limit|maximum|max|included?|includes?|up to|allowance|quota)\b/i.test(question)) {
    return { ...base, category: "limit", key: limit[1], detail: `${limit[1].split(":")[1]} limit` };
  }
  if (/\b(?:how much|price[ds]?|pricing|costs?|charged?|fees?|pay)\b/i.test(question)) {
    return { ...base, category: "pricing", key: "price", detail: "price" };
  }
  return null;
}

function listOf(items: string[]): string {
  return items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function phrase(question: Question, chosen: ApprovedFact[]): string {
  const first = chosen[0];
  const plan = first.scope.plan ? `The ${first.scope.plan} plan` : first.subject;
  switch (question.category) {
    case "pricing":
      return `${plan} costs ${chosen.map(describeFact).join(", or ")}.`;
    case "limit":
      return `${plan} includes ${first.value === "unlimited" ? "" : "up to "}${describeFact(first)}.`;
    case "support":
      return chosen.map((fact) => `${fact.scope.plan ?? fact.subject} customers receive a first response within ${describeFact(fact)}.`).join(" ");
    case "time":
      return chosen.map((fact) => `${fact.subject}: ${fact.key === "time:doors" ? "doors open at" : fact.key === "time:end" ? "ends at" : "starts at"} ${describeFact(fact)}.`).join(" ");
    case "date":
      return chosen.map((fact) => `${fact.subject[0].toUpperCase()}${fact.subject.slice(1)}: ${describeFact(fact)}.`).join(" ");
    case "feature": {
      if (question.plan) return `${first.value ? "Yes" : "No"}. ${first.attribute} is ${first.value ? "available" : "not available"} on the ${first.scope.plan} plan.`;
      const yes = chosen.filter((fact) => fact.value === true && fact.scope.plan).map((fact) => fact.scope.plan!);
      const no = chosen.filter((fact) => fact.value === false && fact.scope.plan).map((fact) => fact.scope.plan!);
      const parts = [];
      if (yes.length) parts.push(`is available on the ${listOf(yes)} plan${yes.length === 1 ? "" : "s"}`);
      if (no.length) parts.push(`is not available on the ${listOf(no)} plan${no.length === 1 ? "" : "s"}`);
      return `${first.attribute} ${parts.join(" and ")}.`;
    }
  }
}

const abstain = (reason: string, interpretation: VerificationResult["interpretation"] = null): VerificationResult => ({
  status: "insufficient_evidence",
  answer: null,
  citations: [],
  reason,
  interpretation,
  method: "rule_based",
});

/**
 * Answer a question from the approved facts, and say whether the uploaded
 * content agrees.
 *
 * Rule-based: the question is matched against fixed patterns and the names in
 * the approved facts. An answer is only "verified" when an excerpt that is
 * literally present in a supplied document states it, and no document
 * contradicts it. Every citation is re-checked against the document text
 * before it is returned; nothing is quoted that is not there.
 */
export async function verifyAnswer(input: VerifyAnswerInput): Promise<VerificationResult> {
  const asOf = input.asOf ?? today();
  const facts = input.approvedFacts;
  const lexicon = buildLexicon(facts);
  const question = interpret(input.question, lexicon, facts);
  if (!question) {
    return abstain("This question is outside what the engine can verify. It answers questions about prices, plan limits, feature availability, support response times and dates that are covered by approved facts.");
  }
  const interpretation = { category: question.category, subject: null as string | null, plan: question.plan, detail: question.detail };
  const otherProduct = findProducts(input.question, lexicon).find((product) => !product.known);
  if (otherProduct) return abstain(`There are no approved facts for “${otherProduct.name}”, so nothing can be verified about it.`, interpretation);
  const unknownPlan = findPlans(input.question, lexicon).find((plan) => !plan.known);
  if (unknownPlan) return abstain(`There are no approved facts for a “${unknownPlan.name}” plan.`, interpretation);

  const inEffect = (fact: ApprovedFact) =>
    question.past ? !!fact.effectiveUntil && fact.effectiveUntil < asOf : (!fact.effectiveDate || fact.effectiveDate <= asOf) && (!fact.effectiveUntil || fact.effectiveUntil >= asOf);
  let chosen = facts.filter((fact) => fact.category === question.category && inEffect(fact));
  if (question.factIds) chosen = chosen.filter((fact) => question.factIds!.includes(fact.id));
  else if (question.key) chosen = chosen.filter((fact) => fact.key === question.key);
  if (question.plan) chosen = chosen.filter((fact) => fact.scope.plan === question.plan);
  if (question.category === "pricing") {
    if (question.billing) chosen = chosen.filter((fact) => fact.scope.billingPeriod === question.billing);
    const currencies = chosen.map((fact) => fact.scope.currency ?? fact.unit);
    const currency = question.currency ?? ["USD", ...currencies].find((entry) => currencies.includes(entry)) ?? null;
    chosen = chosen.filter((fact) => (fact.scope.currency ?? fact.unit) === currency);
  }
  if (question.category === "support" && chosen.some((fact) => fact.scope.severity)) {
    const bySeverity = chosen.filter((fact) => (question.critical ? fact.scope.severity === "critical" : fact.scope.severity !== "critical"));
    if (bySeverity.length) chosen = bySeverity;
  }
  interpretation.subject = chosen[0]?.subject ?? null;

  if (!chosen.length) {
    const what = question.past ? "No earlier approved value is on record" : "No approved fact covers";
    return abstain(`${what} ${question.detail}${question.plan ? ` for the ${question.plan} plan` : ""}. The engine does not answer from unapproved content alone.`, interpretation);
  }
  // Without a plan, an answer is only safe when every plan has the same value (features list all plans instead).
  const plansCovered = [...new Set(chosen.map((fact) => fact.scope.plan).filter(Boolean))] as string[];
  if (!question.plan && plansCovered.length > 1 && question.category !== "feature") {
    return abstain(`The answer depends on the plan. Ask about one of: ${listOf(plansCovered)}.`, interpretation);
  }

  const result = await scan({ documents: input.documents, approvedFacts: facts, asOf });
  const byId = new Map(input.documents.map((document) => [document.id, document]));
  const present = (documentId: string, page: number, excerpt: string) => byId.get(documentId)?.pages.find((entry) => entry.number === page)?.text.includes(excerpt) ?? false;
  const citations: Citation[] = [];
  const cite = (documentId: string, page: number, excerpt: string, role: Citation["role"]) => {
    if (!present(documentId, page, excerpt)) return false;
    if (!citations.some((entry) => entry.documentId === documentId && entry.excerpt === excerpt)) {
      citations.push({ documentId, documentName: byId.get(documentId)!.name, page, excerpt, role, workingCopy: (byId.get(documentId)!.corrections?.length ?? 0) > 0 });
    }
    return true;
  };

  const chosenIds = new Set(chosen.map((fact) => fact.id));
  const unsupported: ApprovedFact[] = [];
  for (const fact of chosen) {
    let supported = false;
    if (fact.evidence && evidenceSupports(fact)) supported = cite(fact.evidence.documentId, fact.evidence.page, fact.evidence.excerpt, "approved");
    for (const finding of result.findings) {
      // The approved excerpt itself is already cited; any other sentence that states the value counts,
      // including one in the authoritative document after it has been corrected.
      const isApprovedExcerpt = finding.documentId === fact.evidence?.documentId && finding.excerpt === fact.evidence?.excerpt && evidenceSupports(fact);
      if (finding.factId !== fact.id || finding.status !== "verified" || isApprovedExcerpt) continue;
      if (citations.filter((entry) => entry.role === "supporting").length >= 3 && supported) break;
      supported = cite(finding.documentId, finding.page, finding.excerpt, "supporting") || supported;
    }
    if (!supported) unsupported.push(fact);
  }
  const answer = phrase(question, chosen);
  if (unsupported.length) {
    return {
      ...abstain(
        `The approved value (${describeFact(unsupported[0])}) is not backed by any excerpt in the supplied documents. It may have been edited by a reviewer. An answer is only verified when a document states it.`,
        interpretation,
      ),
      citations,
    };
  }
  if (question.past) {
    return { status: "historical", answer: `Until ${formatDate(chosen[0].effectiveUntil!)}: ${answer}`, citations, reason: "This is an earlier approved value that has since been replaced.", interpretation, method: "rule_based" };
  }

  const against = result.findings.filter((finding) => finding.factId && chosenIds.has(finding.factId) && (finding.status === "conflict" || finding.status === "outdated"));
  for (const finding of against) cite(finding.documentId, finding.page, finding.excerpt, "conflicting");
  if (against.length) {
    const status: Status = against.some((finding) => finding.status === "conflict") ? "conflict" : "outdated";
    const documents = [...new Set(against.map((finding) => byId.get(finding.documentId)!.name))];
    return {
      status,
      answer,
      citations,
      reason: `The approved answer is shown, but ${documents.length} document${documents.length === 1 ? "" : "s"} still state${documents.length === 1 ? "s" : ""} something different (${listOf(documents)}). An AI system reading this content could repeat the wrong value until it is corrected.`,
      interpretation,
      method: "rule_based",
    };
  }
  const supporting = citations.filter((entry) => entry.role === "supporting").length;
  return {
    status: "verified",
    answer,
    citations,
    reason: `Stated by the approved source${supporting ? ` and ${supporting} other excerpt${supporting === 1 ? "" : "s"}` : ""}, and no scanned document contradicts it.`,
    interpretation,
    method: "rule_based",
  };
}

/**
 * Check a draft answer (for example from a language model) before showing it.
 * The draft passes only when the engine can verify the question itself and
 * every price, date and number in the draft appears in the verified answer.
 */
export async function checkDraftAnswer(input: VerifyAnswerInput & { draft: string }): Promise<{ supported: boolean; problems: string[]; verification: VerificationResult }> {
  const verification = await verifyAnswer(input);
  const problems: string[] = [];
  if (verification.status !== "verified" || !verification.answer) {
    problems.push(`The engine could not verify this question (${verification.status}), so no draft answer can be shown as verified.`);
    return { supported: false, problems, verification };
  }
  const allowed = verification.answer;
  const allowedMoney = findMoney(allowed);
  for (const money of findMoney(input.draft)) {
    if (!allowedMoney.some((entry) => entry.amount === money.amount && entry.currency === money.currency)) problems.push(`The draft states ${money.text}, which is not in the verified answer.`);
  }
  const allowedDates = findDates(allowed).map((date) => date.value);
  for (const date of findDates(input.draft)) {
    if (!allowedDates.includes(date.value)) problems.push(`The draft states the date ${date.text}, which is not in the verified answer.`);
  }
  const numbers = (text: string) => (text.replace(/[$€£]\s?[\d,.]+/g, " ").match(/\b\d[\d,]*(?:\.\d+)?\b/g) ?? []).map((entry) => entry.replace(/,/g, ""));
  const allowedNumbers = new Set(numbers(allowed));
  const dateDigits = new Set(findDates(input.draft).flatMap((date) => date.text.match(/\d+/g) ?? []));
  for (const number of numbers(input.draft)) {
    if (!allowedNumbers.has(number) && !dateDigits.has(number)) problems.push(`The draft states the number ${number}, which is not in the verified answer.`);
  }
  return { supported: problems.length === 0, problems: [...new Set(problems)], verification };
}

export type { PreflightDocument };
