import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { expect, test } from "vitest";
import { scan, type Finding, type Status } from "../src";
import { AS_OF, demoWorkspace, resolveFact } from "./helpers";

interface Expected {
  document: string;
  status: Status;
  fact: string;
  evidence: string;
  page?: number;
  note?: string;
}
const truth = JSON.parse(readFileSync(new URL("../demo-workspace/ground-truth.json", import.meta.url), "utf8")) as {
  documents: string[];
  ocrRequired: string[];
  embeddedInstructions: Array<{ document: string; evidence: string }>;
  expectedFindings: Expected[];
  expectedNoFinding: Array<{ document: string; evidence: string; why: string }>;
};
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

test("ground-truth evidence is literally present in the ingested documents", async () => {
  const { documents } = await demoWorkspace();
  expect(documents.map((document) => document.name).sort()).toEqual([...truth.documents].sort());
  for (const entry of [...truth.expectedFindings, ...truth.expectedNoFinding]) {
    if (entry.evidence.startsWith("window.analytics")) continue; // script content: must be absent, checked below
    const document = documents.find((candidate) => candidate.name === entry.document)!;
    const text = squash(document.pages.map((page) => page.text).join("\n"));
    expect(text, `${entry.document}: ${entry.evidence}`).toContain(entry.evidence);
  }
});

test("measured accuracy against the ground truth", async () => {
  const { documents, approvedFacts } = await demoWorkspace();
  const result = await scan({ documents, approvedFacts, asOf: AS_OF });
  const nameOf = new Map(documents.map((document) => [document.id, document.name]));

  // One-to-one matching: same document, same fact, same status, excerpt contains the evidence.
  const unused = new Set<Finding>(result.findings);
  const missed: Expected[] = [];
  const wrongStatus: Array<{ expected: Expected; got: Status }> = [];
  for (const expected of truth.expectedFindings) {
    const fact = resolveFact(expected.fact, approvedFacts);
    expect(fact, `ground-truth fact ${expected.fact} must exist among the drafted facts`).not.toBeNull();
    const sameClaim = (finding: Finding) =>
      nameOf.get(finding.documentId) === expected.document &&
      (fact === "any" || finding.factId === (fact as { id: string }).id) &&
      squash(finding.excerpt).includes(expected.evidence) &&
      (expected.page === undefined || finding.page === expected.page);
    const exact = [...unused].find((finding) => sameClaim(finding) && finding.status === expected.status);
    if (exact) {
      unused.delete(exact);
      continue;
    }
    const other = [...unused].find(sameClaim);
    if (other) {
      unused.delete(other);
      wrongStatus.push({ expected, got: other.status });
    } else missed.push(expected);
  }
  const unexpected = [...unused];

  const statuses: Status[] = ["verified", "conflict", "outdated", "historical", "insufficient_evidence"];
  const perStatus = Object.fromEntries(
    statuses.map((status) => {
      const expected = truth.expectedFindings.filter((entry) => entry.status === status).length;
      const produced = result.findings.filter((finding) => finding.status === status).length;
      const correct = expected - missed.filter((entry) => entry.status === status).length - wrongStatus.filter((entry) => entry.expected.status === status).length;
      return [status, { expected, produced, correct, precision: produced ? correct / produced : null, recall: expected ? correct / expected : null }];
    }),
  );

  const forbidden = truth.expectedNoFinding.filter((entry) => result.findings.some((finding) => nameOf.get(finding.documentId) === entry.document && squash(finding.excerpt).includes(entry.evidence)));
  const ocr = truth.ocrRequired.every((name) => documents.find((document) => document.name === name)?.ingestion.status === "ocr_required");
  const instructions = truth.embeddedInstructions.every((entry) =>
    documents.find((document) => document.name === entry.document)!.warnings.some((warning) => warning.type === "embedded_instructions" && warning.excerpt!.includes(entry.evidence)),
  );

  const correct = truth.expectedFindings.length - missed.length - wrongStatus.length;
  const report = {
    dataset: "demo-workspace/ground-truth.json",
    asOf: AS_OF,
    expectedFindings: truth.expectedFindings.length,
    producedFindings: result.findings.length,
    correct,
    accuracy: correct / truth.expectedFindings.length,
    perStatus,
    missed,
    wrongStatus,
    unexpected: unexpected.map((finding) => ({ document: nameOf.get(finding.documentId), status: finding.status, excerpt: finding.excerpt, reason: finding.reason })),
    negatives: { total: truth.expectedNoFinding.length, wronglyFlagged: forbidden },
    scannedPdfReportedAsOcrRequired: ocr,
    embeddedInstructionsFlagged: instructions,
    scanDurationMs: result.summary.durationMs,
  };
  mkdirSync(new URL("../docs/samples/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../docs/samples/evaluation-report.json", import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, perStatus }, null, 1));

  expect(missed, "expected findings the engine did not produce").toEqual([]);
  expect(wrongStatus, "findings with the wrong status").toEqual([]);
  expect(report.unexpected, "findings that are not in the ground truth").toEqual([]);
  expect(forbidden, "look-alikes that must not be flagged").toEqual([]);
  expect(ocr).toBe(true);
  expect(instructions).toBe(true);
});
