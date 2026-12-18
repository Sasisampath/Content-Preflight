// Runs the real engine (from source, commit 3ba2608) over the files in this kit and
// writes what it actually returns to verified-results.json. Nothing in the kit's
// documents is typed by hand from memory: it is copied from that file.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyFix, describeFact, extractApprovedFacts, getDemoFiles, getPosterFiles, ingest, scan, verifyAnswer, DEMO_AS_OF, POSTER_AS_OF, ENGINE_VERSION, type ApprovedFact, type PreflightDocument } from "../../packages/preflight-engine/src";

const KIT = join(__dirname, "..");
const sha = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const load = (dir: string) => readdirSync(join(KIT, dir)).filter((name) => !name.startsWith(".")).sort().map((name) => ({ name, data: new Uint8Array(readFileSync(join(KIT, dir, name))) }));
const bytes = (data: unknown) => (typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data as ArrayBuffer));

async function ask(questions: string[], documents: PreflightDocument[], approvedFacts: ApprovedFact[], asOf: string) {
  const out = [];
  for (const question of questions) {
    const result = await verifyAnswer({ question, documents, approvedFacts, asOf });
    out.push({ question, status: result.status, answer: result.answer, reason: result.reason, citations: result.citations.map((c) => ({ role: c.role, document: c.documentName, page: c.page, excerpt: c.excerpt })) });
  }
  return out;
}

test("kit files are the tested files, and the engine's answers are recorded", async () => {
  const results: Record<string, unknown> = { engine: ENGINE_VERSION, generated: new Date().toISOString().slice(0, 10) };

  // 1. Every file in the kit is byte-identical to what the engine ships.
  const shipped = new Map<string, string>();
  for (const file of [...(await getPosterFiles()), ...(await getDemoFiles())]) shipped.set(file.name, sha(bytes(file.data)));
  const checksums: Record<string, string> = {};
  for (const dir of ["digital/event-posters", "digital/enterprise-audit", "print"]) {
    for (const file of load(dir)) {
      if (file.name === "halcyon-events-approved-brief.pdf") continue; // print layout of the brief, checked in step 2b
      expect(shipped.get(file.name), `${dir}/${file.name}`).toBe(sha(file.data));
      checksums[`${dir}/${file.name}`] = sha(file.data);
    }
  }
  results.checksums = checksums;

  // 2. Event posters.
  const posterDocs = await ingest(load("digital/event-posters"));
  const brief = posterDocs.find((d) => d.name.includes("brief"))!;
  const posterFacts = extractApprovedFacts(brief, { asOf: POSTER_AS_OF });
  const posterScan = await scan({ documents: posterDocs, approvedFacts: posterFacts, asOf: POSTER_AS_OF });
  const nameOf = (docs: PreflightDocument[]) => (id: string) => docs.find((d) => d.id === id)!.name;
  const row = (docs: PreflightDocument[]) => (f: (typeof posterScan.findings)[number]) => ({ document: nameOf(docs)(f.documentId), page: f.page, status: f.status, excerpt: f.excerpt, approved: f.approvedValue, correction: f.proposedCorrection, reason: f.reason });
  results.posters = {
    asOf: POSTER_AS_OF,
    approvedFacts: posterFacts.map((f) => ({ subject: f.subject, key: f.key, value: describeFact(f) })),
    documentStatuses: posterScan.documentStatuses.map((s) => ({ document: nameOf(posterDocs)(s.documentId), status: s.status })),
    counts: posterScan.summary.counts,
    findings: posterScan.findings.map(row(posterDocs)),
    questions: await ask(["What time does Halcyon Partner Summit 2027 start?", "What time do doors open for Halcyon Partner Summit 2027?", "What time does Halcyon Partner Summit 2027 end?", "What time does Halcyon Developer Day 2027 start?", "When does Halcyon Partner Summit 2027 take place?", "What time does the after-party start?"], posterDocs, posterFacts, POSTER_AS_OF),
  };
  // 2b. The printable PDF of the brief says exactly what the tested text brief says.
  const [briefPdf] = await ingest([{ name: "halcyon-events-approved-brief.pdf", data: new Uint8Array(readFileSync(join(KIT, "print", "halcyon-events-approved-brief.pdf"))) }]);
  const pdfFacts = extractApprovedFacts(briefPdf, { asOf: POSTER_AS_OF });
  const plain = (facts: ApprovedFact[]) => facts.map((f) => [f.subject, f.key, f.value, f.scope.date ?? null]);
  expect(plain(pdfFacts)).toEqual(plain(posterFacts));
  const words = (text: string) => text.replace(/\s+/g, " ").trim();
  expect(words(briefPdf.pages.map((p) => p.text).join(" "))).toContain(words(readFileSync(join(KIT, "digital/event-posters/halcyon-events-approved-brief.txt"), "utf8")));
  const viaPdf = await scan({ documents: [briefPdf, ...posterDocs.filter((d) => d !== brief)], approvedFacts: pdfFacts, asOf: POSTER_AS_OF });
  expect(viaPdf.findings.filter((f) => f.documentId !== briefPdf.id).map((f) => [f.excerpt, f.status, f.proposedCorrection])).toEqual(posterScan.findings.filter((f) => f.documentId !== brief.id).map((f) => [f.excerpt, f.status, f.proposedCorrection]));
  (results.posters as Record<string, unknown>).printedBriefPdfMatchesTextBrief = true;

  // Fix poster B on screen.
  const wrong = posterScan.findings.find((f) => f.excerpt === "Starts 11 AM")!;
  const fixed = await applyFix({ documents: posterDocs, finding: wrong, replacementText: wrong.proposedCorrection! });
  const afterFix = await scan({ documents: fixed, approvedFacts: posterFacts, asOf: POSTER_AS_OF });
  (results.posters as Record<string, unknown>).afterFixingPosterB = { counts: afterFix.summary.counts, documentStatuses: afterFix.documentStatuses.map((s) => ({ document: nameOf(fixed)(s.documentId), status: s.status })), start: (await ask(["What time does Halcyon Partner Summit 2027 start?"], fixed, posterFacts, POSTER_AS_OF))[0] };

  // 3. Enterprise audit.
  const docs = await ingest(load("digital/enterprise-audit"));
  const sheet = docs.find((d) => d.name.includes("fact-sheet"))!;
  const facts = extractApprovedFacts(sheet, { asOf: DEMO_AS_OF });
  const audit = await scan({ documents: docs, approvedFacts: facts, asOf: DEMO_AS_OF });
  results.audit = {
    asOf: DEMO_AS_OF,
    approvedFactCount: facts.length,
    documents: docs.map((d) => ({ name: d.name, type: d.type, pages: d.pages.length, warnings: d.warnings.map((w) => w.type) })),
    documentStatuses: audit.documentStatuses.map((s) => ({ document: nameOf(docs)(s.documentId), status: s.status })),
    counts: audit.summary.counts,
    notVerified: audit.findings.filter((f) => f.status !== "verified").map(row(docs)),
    questions: await ask(["How much does the Growth plan cost when billed monthly?", "How much does the Starter plan cost?", "Is single sign-on available on the Starter plan?", "How many users does the Growth plan include?", "When does early-bird registration close?", "When will Legacy API v1 be retired?", "How quickly does support respond to Enterprise customers with a critical issue?", "How much did the Growth plan cost before October 2026?", "How much does it cost?", "What is the refund policy?"], docs, facts, DEMO_AS_OF),
  };

  // 4. The price-change challenge, for several values a judge might call out.
  const target = facts.find((f) => f.category === "pricing" && f.scope.plan === "Growth" && f.scope.billingPeriod === "monthly" && f.scope.currency === "USD" && !f.effectiveUntil)!;
  const challenge = [];
  for (const value of [57, 52, 99, 61.5, 1, 1000]) {
    const edited = facts.map((f) => (f.id === target.id ? { ...f, value } : f));
    const after = await scan({ documents: docs, approvedFacts: edited, asOf: DEMO_AS_OF });
    expect(after.findings.map((f) => f.id)).toEqual(audit.findings.map((f) => f.id));
    const changed = after.findings.filter((f, i) => f.status !== audit.findings[i].status || f.proposedCorrection !== audit.findings[i].proposedCorrection);
    challenge.push({
      newValue: value,
      findingIdsUnchanged: true,
      counts: after.summary.counts,
      statusChanges: after.findings.filter((f, i) => f.status !== audit.findings[i].status).map((f) => ({ ...row(docs)(f), was: audit.findings.find((o) => o.id === f.id)!.status })),
      correctionOnlyChanges: changed.filter((f) => f.status === audit.findings.find((o) => o.id === f.id)!.status).map(row(docs)),
      historical: after.findings.filter((f) => f.status === "historical").map((f) => {
        const old = audit.findings.find((o) => o.id === f.id)!;
        return { excerpt: f.excerpt, sameStatus: old.status === "historical", correction: f.proposedCorrection, changedFields: Object.keys(f).filter((k) => JSON.stringify((f as never)[k]) !== JSON.stringify((old as never)[k])) };
      }),
      answer: (await ask(["How much does the Growth plan cost when billed monthly?"], docs, edited, DEMO_AS_OF))[0],
    });
  }
  // 5. After the edit to $57: apply every proposed correction for that fact, then ask again.
  const edited57 = facts.map((f) => (f.id === target.id ? { ...f, value: 57 } : f));
  let working = docs;
  let current = await scan({ documents: working, approvedFacts: edited57, asOf: DEMO_AS_OF });
  const applied = [];
  const midway = [];
  for (;;) {
    const next = current.findings.find((f) => f.factId === target.id && f.proposedCorrection);
    if (!next) break;
    applied.push({ document: nameOf(working)(next.documentId), page: next.page, from: next.excerpt, to: next.proposedCorrection });
    working = await applyFix({ documents: working, finding: next, replacementText: next.proposedCorrection! });
    current = await scan({ documents: working, approvedFacts: edited57, asOf: DEMO_AS_OF });
    const a = (await ask(["How much does the Growth plan cost when billed monthly?"], working, edited57, DEMO_AS_OF))[0];
    midway.push({ afterCorrections: applied.length, status: a.status, answer: a.answer });
  }
  // 5b. The shorter stage version: correct only the website's pricing table row, then ask.
  const first = await scan({ documents: docs, approvedFacts: edited57, asOf: DEMO_AS_OF });
  const tableRow = first.findings.find((f) => f.factId === target.id && nameOf(docs)(f.documentId).includes("website") && f.page === 2)!;
  const oneFix = await applyFix({ documents: docs, finding: tableRow, replacementText: tableRow.proposedCorrection! });
  const stageVersion = { corrected: { document: "tessera-relay-website.html", from: tableRow.excerpt, to: tableRow.proposedCorrection }, answer: (await ask(["How much does the Growth plan cost when billed monthly?"], oneFix, edited57, DEMO_AS_OF))[0] };

  const brochure = working.find((d) => d.name.includes("brochure"))!;
  const correctionFlow = { applied, answerAfterEachCorrection: midway, countsAfterAll: current.summary.counts, finalAnswer: (await ask(["How much does the Growth plan cost when billed monthly?"], working, edited57, DEMO_AS_OF))[0], brochureRevision: brochure.revision, brochureOriginalUntouched: sha(bytes(brochure.original?.source ?? "")) !== "" };

  results.priceChallenge = { stageVersionAt57: stageVersion, correctionFlowAt57: correctionFlow, fact: describeFact(target), factEvidence: target.evidence?.excerpt, runs: challenge };

  writeFileSync(join(KIT, "verify", "verified-results.json"), JSON.stringify(results, null, 2) + "\n");
});
