import { ingest, extractApprovedFacts, getDemoWorkspace, type ApprovedFact, type PreflightDocument } from "../src";

export const AS_OF = "2026-12-17";

let demo: ReturnType<typeof getDemoWorkspace> | null = null;
export const demoWorkspace = () => (demo ??= getDemoWorkspace());

export async function textDoc(name: string, content: string): Promise<PreflightDocument> {
  return (await ingest([{ name, data: content }]))[0];
}

export const FACT_SHEET = `ACME DESK — APPROVED FACT SHEET

Version 2.0
Effective date: 1 June 2026

PRICING

The Team plan costs $30 per user per month when billed monthly.
The Team plan costs $25 per user per month when billed annually.
The Business plan costs $60 per user per month when billed monthly.
Until 31 May 2026, the Team plan was $28 per user per month when billed monthly.

LIMITS

The Team plan includes up to 20 users.

FEATURES

Custom roles are available only on the Business plan.

SUPPORT

Team customers receive a first response within 1 business day.

DATES

Acme Summit 2027 takes place on 4 May 2027 in Dublin.
`;

/** A small workspace: an approved fact sheet plus one document under test. */
export async function workspace(content: string, name = "content.txt"): Promise<{ documents: PreflightDocument[]; facts: ApprovedFact[]; sheet: PreflightDocument; doc: PreflightDocument }> {
  const sheet = await textDoc("fact-sheet.txt", FACT_SHEET);
  const doc = await textDoc(name, content);
  return { documents: [sheet, doc], facts: extractApprovedFacts(sheet, { asOf: AS_OF }), sheet, doc };
}

/** Resolve a ground-truth fact reference such as "pricing/Growth/monthly/USD" to an approved fact. */
export function resolveFact(reference: string, facts: ApprovedFact[]): ApprovedFact | null | "any" {
  const [head, a, b, c] = reference.split("/");
  if (a === "*") return "any";
  const current = facts.filter((fact) => !fact.effectiveUntil);
  if (head === "pricing") return current.find((fact) => fact.category === "pricing" && fact.scope.plan === a && fact.scope.billingPeriod === b && fact.scope.currency === (c ?? "USD")) ?? null;
  if (head.startsWith("limit:")) return current.find((fact) => fact.key === head && fact.scope.plan === a) ?? null;
  if (head.startsWith("feature:")) {
    const name = head.slice(8);
    return current.find((fact) => fact.category === "feature" && fact.scope.plan === a && [fact.attribute, ...(fact.aliases ?? [])].some((alias) => alias.toLowerCase() === name)) ?? null;
  }
  if (head === "support") return current.find((fact) => fact.category === "support" && fact.scope.plan === a) ?? null;
  if (head === "date") return current.find((fact) => fact.category === "date" && fact.subject.toLowerCase().startsWith(a)) ?? null;
  return null;
}
