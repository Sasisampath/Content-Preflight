import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { extractApprovedFacts, ingest, scan, type Finding } from "../src";

/**
 * Blind holdout evaluation.
 *
 * holdout/holdout.json was written by a separate agent that had no access to
 * the engine's code, tests, docs or sample data, only a one-page statement of
 * the product rules. The scoring rules below were fixed before the first run.
 *
 * The first run is written once to docs/samples/holdout-first-run.json and
 * never overwritten. Later runs go to holdout-current.json. Anything fixed
 * after reading first-run failures makes the current number a tuned one.
 */
interface Expected {
  status: string;
  evidence: string;
  about: string;
}
interface Case {
  id: string;
  category: string;
  tests: string;
  format: "text" | "html";
  text: string;
  expected: Expected[];
}
const file = new URL("../holdout/holdout.json", import.meta.url);
const raw = readFileSync(file);
const holdout = JSON.parse(raw.toString("utf8")) as { asOf: string; workspaces: Array<{ id: string; factSheetName: string; factSheet: string; cases: Case[] }> };
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** One-to-one matching: same status, and the excerpt and the evidence contain one another. */
function match(expected: Expected[], findings: Finding[]) {
  const left = [...findings];
  const missed: Expected[] = [];
  for (const entry of expected) {
    const evidence = squash(entry.evidence);
    const at = left.findIndex((finding) => finding.status === entry.status && (squash(finding.excerpt).includes(evidence) || evidence.includes(squash(finding.excerpt))));
    if (at < 0) missed.push(entry);
    else left.splice(at, 1);
  }
  return { missed, extra: left };
}

test("blind holdout: measured accuracy", async () => {
  const rows: Array<{ id: string; category: string; tests: string; strictPass: boolean; flagPass: boolean; expected: number; missed: Expected[]; extra: Array<{ status: string; category: string; excerpt: string; reason: string }> }> = [];
  let factsDrafted = 0;
  for (const workspace of holdout.workspaces) {
    const [sheet] = await ingest([{ name: workspace.factSheetName, data: workspace.factSheet }]);
    const facts = extractApprovedFacts(sheet, { asOf: holdout.asOf });
    factsDrafted += facts.length;
    for (const entry of workspace.cases) {
      const [doc] = await ingest([{ name: `${entry.id}.${entry.format === "html" ? "html" : "txt"}`, data: entry.text }]);
      const result = await scan({ documents: [sheet, doc], approvedFacts: facts, asOf: holdout.asOf });
      const findings = result.findings.filter((finding) => finding.documentId === doc.id);
      const strict = match(entry.expected, findings);
      const flagged = (status: string) => status !== "verified";
      const flags = match(entry.expected.filter((item) => flagged(item.status)), findings.filter((finding) => flagged(finding.status)));
      rows.push({
        id: entry.id,
        category: entry.category,
        tests: entry.tests,
        strictPass: !strict.missed.length && !strict.extra.length,
        flagPass: !flags.missed.length && !flags.extra.length,
        expected: entry.expected.length,
        missed: strict.missed.map((item) => ({ status: item.status, evidence: item.evidence, about: item.about })),
        extra: strict.extra.map((finding) => ({ status: finding.status, category: finding.category, excerpt: finding.excerpt, reason: finding.reason })),
      });
    }
  }
  const total = rows.length;
  const expectedEntries = rows.reduce((sum, row) => sum + row.expected, 0);
  const missedEntries = rows.reduce((sum, row) => sum + row.missed.length, 0);
  const extras = rows.flatMap((row) => row.extra);
  const byCategory = Object.fromEntries(
    [...new Set(rows.map((row) => row.category))].map((category) => {
      const own = rows.filter((row) => row.category === category);
      return [category, { cases: own.length, strictPass: own.filter((row) => row.strictPass).length, flagPass: own.filter((row) => row.flagPass).length }];
    }),
  );
  const report = {
    dataset: "holdout/holdout.json",
    sha256: createHash("sha256").update(raw).digest("hex"),
    asOf: holdout.asOf,
    scoring: {
      strict: "a case passes when every expected entry is matched by a finding of the same status on the same text, and no finding is left over",
      flag: "the same, counting only findings that are not 'verified' (what a reviewer would be shown as needing attention)",
    },
    cases: total,
    factsDraftedFromFactSheets: factsDrafted,
    strictPass: rows.filter((row) => row.strictPass).length,
    strictAccuracy: rows.filter((row) => row.strictPass).length / total,
    flagPass: rows.filter((row) => row.flagPass).length,
    flagAccuracy: rows.filter((row) => row.flagPass).length / total,
    expectedEntries,
    entriesMatched: expectedEntries - missedEntries,
    entryRecall: (expectedEntries - missedEntries) / expectedEntries,
    unexpectedFindings: extras.length,
    falseAlarms: extras.filter((finding) => finding.status === "conflict" || finding.status === "outdated").length,
    byCategory,
    failures: rows.filter((row) => !row.strictPass),
  };
  const firstRun = new URL("../docs/samples/holdout-first-run.json", import.meta.url);
  if (!existsSync(firstRun)) writeFileSync(firstRun, JSON.stringify({ note: "First run. Written once, before any holdout failure was inspected.", ...report }, null, 2) + "\n");
  writeFileSync(new URL("../docs/samples/holdout-current.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  const { failures: _failures, ...headline } = report;
  console.log(JSON.stringify(headline, null, 1));
  // The frozen file must not change. Accuracy is reported, not asserted.
  expect(report.sha256).toBe(JSON.parse(readFileSync(firstRun, "utf8")).sha256);
});
