import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { applyFix, exportDocument, scan, verifyAnswer, type PreflightDocument } from "../src";
import { AS_OF, demoWorkspace } from "./helpers";

/**
 * Writes docs/samples/*.json from a real run of the sample workspace, so the
 * documented responses can never drift from what the engine returns.
 * Long page text and file sources are shortened for readability (marked "…").
 */
const out = new URL("../docs/samples/", import.meta.url);
const write = (name: string, value: unknown) => writeFileSync(new URL(name, out), JSON.stringify(value, null, 2) + "\n");
const clip = (text: string, length = 280) => (text.length > length ? `${text.slice(0, length)}… [${text.length} characters in total]` : text);
const brief = (document: PreflightDocument) => ({
  ...document,
  pages: document.pages.map((page) => ({ ...page, text: clip(page.text), ...(page.annotations ? { annotations: `[${page.annotations.length} table-cell annotations omitted]` } : {}) })),
  ...(document.source !== undefined ? { source: clip(document.source, 160) } : {}),
  ...(document.original ? { original: "[pages, source and version of the document as uploaded]" } : {}),
});

test("write sample responses", async () => {
  mkdirSync(out, { recursive: true });
  const { documents, approvedFacts, suggestedQuestion, authoritativeDocumentId, sampleQuestions } = await demoWorkspace();
  write("ingest.documents.json", documents.map(brief));
  write("approved-facts.json", approvedFacts);
  write("get-demo-workspace.json", { documents: `[${documents.length} documents, see ingest.documents.json]`, approvedFacts: `[${approvedFacts.length} facts, see approved-facts.json]`, suggestedQuestion, authoritativeDocumentId, sampleQuestions, asOf: AS_OF });

  const result = await scan({ documents, approvedFacts, asOf: AS_OF });
  write("scan-result.json", result);

  const finding = result.findings.find((entry) => entry.status === "conflict" && entry.category === "date" && documents.find((document) => document.id === entry.documentId)!.type === "html")!;
  const revised = await applyFix({ documents, finding, replacementText: finding.proposedCorrection! });
  const working = revised.find((document) => document.id === finding.documentId)!;
  write("apply-fix.json", { input: { finding, replacementText: finding.proposedCorrection }, updatedDocument: brief(working), export: { ...exportDocument(working), content: clip(exportDocument(working).content, 160) } });

  const pdfFinding = result.findings.find((entry) => entry.status === "outdated" && documents.find((document) => document.id === entry.documentId)!.type === "pdf")!;
  const pdfRevised = await applyFix({ documents, finding: pdfFinding, replacementText: pdfFinding.proposedCorrection! });
  write("pdf-correction-patch.json", JSON.parse(exportDocument(pdfRevised.find((document) => document.id === pdfFinding.documentId)!).content));

  const ask = (question: string) => verifyAnswer({ question, documents, approvedFacts, asOf: AS_OF });
  const answers = {
    verified: await ask("How much does the Starter plan cost when billed monthly?"),
    conflict: await ask(suggestedQuestion),
    historical: await ask("How much did the Growth plan cost before October 2026?"),
    insufficient_evidence: await ask("What is the refund policy?"),
    needs_a_plan: await ask("How much does it cost?"),
  };
  write("verify-answer.json", answers);
  expect(answers.verified.status).toBe("verified");
  expect(answers.conflict.status).toBe("conflict");
  expect(answers.insufficient_evidence.status).toBe("insufficient_evidence");
  console.log(JSON.stringify(answers.historical), JSON.stringify(answers.needs_a_plan));
});
