# Content Preflight engine

Finds content that contradicts, or has fallen behind, an approved source of truth — before an AI system repeats it.

It runs entirely in the browser (or Node 20+). It makes no network calls, uses no API keys and costs nothing to run.

```js
import { getDemoWorkspace, scan, applyFix, verifyAnswer } from "./preflight-engine.js";

const { documents, approvedFacts, suggestedQuestion } = await getDemoWorkspace();
const result = await scan({ documents, approvedFacts });
const answer = await verifyAnswer({ question: suggestedQuestion, documents, approvedFacts });
```

The full contract, with field-by-field notes and UI guidance, is in [docs/INTEGRATION.md](docs/INTEGRATION.md). Real responses are in [docs/samples](docs/samples).

## What it does

| Step | Function | Notes |
| --- | --- | --- |
| Read files | `ingest(files)` | Native-text PDF (PDF.js), HTML, plain text and Markdown. Keeps exact text, page numbers or section headings, and version details. Scanned PDFs come back as `ocr_required` with no text. |
| Draft approved facts | `extractApprovedFacts(document)` | From the document the user chooses as authoritative. The newest document is never assumed to be the authority. Facts are plain objects the UI can edit. |
| Scan | `scan({ documents, approvedFacts }, onProgress)` | Extracts pricing, date, feature, plan-limit and support-response statements, and compares each with the approved facts. |
| Correct | `applyFix({ documents, finding, replacementText })` | Makes a revised working copy after a reviewer approves. Never changes a document on its own. |
| Answer | `verifyAnswer({ question, documents, approvedFacts })` | A verified answer with citations, a warning about conflicting content, or a refusal. |
| Sample | `getDemoWorkspace()` | Seven fictional files that go through the same `ingest` and `extractApprovedFacts` as uploads. Nothing is pre-computed. |

Statuses everywhere: `verified`, `conflict`, `outdated`, `historical`, `insufficient_evidence`.

## How it decides (and what it is not)

**This engine is deterministic. It is rules and normalisation, not AI inference.** Every finding carries `method: "deterministic"`, and every answer `method: "rule_based"`. Please do not label its output as AI-generated in the product.

A statement is only compared with an approved fact when its scope can be established:

- **Plan.** No plan named → `insufficient_evidence`. A plan with no approved fact → `insufficient_evidence`.
- **Product.** A statement about another product (for example "Tessera Vault") produces no finding.
- **Currency.** Currencies are never converted. A price in a currency with no approved fact → `insufficient_evidence`.
- **Billing period.** Monthly and annual prices are separate facts. A per-year figure is compared with twelve times the per-month one.
- **History.** "was", "previously", "until 30 September", "from $45 to $49" → `historical`, not a conflict. A document that says it is archived or superseded is treated as history throughout.
- **Outdated vs conflict.** `outdated` means the value equals an approved value that has since been replaced. Any other mismatch is a `conflict`.
- **Future changes.** A dated future price is compared only with an approved fact that takes effect then.

Every finding quotes the exact text from the document (`excerpt`) and, when there is one, from the approved source (`approvedExcerpt`). Semantic similarity is not used at all.

Text inside documents is treated as content, never as instructions. Phrases addressed to AI systems ("ignore the approved fact sheet…") are flagged with an `embedded_instructions` warning and scanned like any other sentence.

## Measured accuracy

Run `npm run eval`. Results from the current build, as of 17 December 2026:

| Dataset | What it is | Result |
| --- | --- | --- |
| `demo-workspace/ground-truth.json` | 92 expected findings and 13 look-alikes that must not be flagged, across the 7 sample files. Written by hand before the engine was run on them. | **92 / 92** correct status and evidence. 0 unexpected findings. 0 of 13 look-alikes flagged. |
| `tests/variants.json` | 40 differently worded statements against a second, unrelated fact sheet. Written before the engine was run on them. | **37 / 40** (92.5%). First run: 27 / 40 (67.5%). |

Read these numbers with care:

- On the very first full run against the sample ground truth, the engine produced one finding that should not exist (a fact sheet's "Effective date" header was drafted as an event date). That was an engine bug and was fixed; the ground truth was not changed.
- The sample workspace was written alongside the engine, and its sentences are fairly regular. 92 / 92 shows the pipeline works end to end on that workspace. It is not an estimate of accuracy on your documents.
- The variants set is the more honest signal. The first run scored 27 / 40. Ten of the thirteen failures were general bugs, which were fixed (for example: "30 dollars", contractions like "aren't", a product name taken from the title, a plan stop-list that swallowed "Business"). The set was not edited to fit. Because fixes were made after seeing the failures, 92.5% is still optimistic for unseen text.
- Both sets are small and in English only. No test covers real customer documents.

### Known failures

These three stay in the dataset and count against the score:

| Statement | Expected | Engine | Why |
| --- | --- | --- | --- |
| "Up to twenty users can join a Team workspace." | verified | nothing | Numbers written as words are not read. |
| "Team customers get custom roles." | conflict | nothing | Feature availability needs an explicit cue ("available", "included", "only", "not"). "get" is too loose to use safely. |
| "Students get Team for $15 per user per month with our education discount." | nothing | conflict | Discount and promotion prices are only recognised next to the amount ("save $…", "$… off"). |

### Other known limits

- **Scanned PDFs and images.** No OCR. They are reported as `ocr_required`.
- **PDF layout.** Text is rebuilt from PDF.js text items line by line. Multi-column pages and tables in PDFs may be read in the wrong order.
- **Tables.** HTML tables are read with their column headers. Tables in plain text need `|` separators.
- **Cross-sentence reference.** A plan is carried from the previous sentence or the nearest heading. "Team is half that" is not read at all.
- **Arithmetic.** Only per-month × 12 = per-year. No discounts, taxes, bundles or totals.
- **Relative dates.** "next Friday" or "in two weeks" are not read. Dates without a year are matched on day and month.
- **Fact drafting.** `extractApprovedFacts` is a draft for a human to review. It reads the same patterns as the scanner, so a fact sheet written in an unusual style will give fewer facts.
- **Questions.** `verifyAnswer` understands price, limit, feature, support-response and date questions about things named in the approved facts. Anything else is refused.
- **Word and other formats.** `.docx`, `.pptx` and images are reported as `unsupported`.

## What was not built

- **Transformers.js was not integrated or evaluated.** The brief allowed it only if it measurably improved accuracy on ordinary laptops. There was no measurement, so it is not in the engine and nothing here claims to use it. The three known failures are the natural place to try it: as a way to *suggest candidates* for a reviewer, never as proof of a contradiction.
- **promptfoo was not used.** There are no prompts or model outputs to evaluate. Accuracy is measured with Vitest against the two datasets above.
- **No language model is called anywhere.** `checkDraftAnswer` is provided so that, if the product later adds a model, its draft answer can be checked against the verified answer before it is shown.
- **No OCR**, and **no rewriting of PDF files** (see "Corrections" in the integration guide).

## Develop

```bash
npm install
npm test            # 33 tests
npm run eval        # accuracy report, also written to docs/samples/evaluation-report.json
npm run build       # dist/preflight-engine.js, dist/preflight-pdf.js, dist/pdf.worker.min.mjs, dist/types
npm run playground  # http://localhost:5184 (add ?built to test the bundle in dist/)
npm run build:demo  # regenerate the sample PDFs and src/demo/files.generated.ts
npm run samples     # regenerate docs/samples from a real run
```

Layout:

```
src/ingest/      PDF, HTML and text readers; version detection
src/extract/     statement splitting and the five claim extractors
src/compare.ts   the decision rules
src/scan.ts  src/fix.ts  src/verify.ts  src/facts.ts
src/demo/        sample workspace loader (files embedded as base64)
demo-workspace/  sample sources, built files, ground-truth.json
tests/           scenarios, ground-truth evaluation, phrasing variants
playground/      developer test page (not the product interface)
```

## Licences

The engine is MIT, like the rest of this repository. Third-party licences are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
