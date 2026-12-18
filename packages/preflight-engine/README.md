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

Run `npm test`. Results from the current build, as of 18 December 2026:

| Dataset | Independent? | First run | Current build |
| --- | --- | --- | --- |
| **Blind holdout** `holdout/holdout.json`: 85 passages, 176 expected findings, 4 unfamiliar products (fleet tracking, veterinary software, coworking, farm management). Pricing 23, clock times 19, features 12, limits 11, support 10, dates 10. | **Yes, for the first run only.** Written by a separate agent that had no access to this repository, the engine or its tests. Expected answers were frozen (sha256 pinned in `tests/holdout.test.ts`) before the engine ever saw it. | **23 / 85 (27%)** passages fully correct. 40 / 85 (47%) with the right set of flagged statements. 61 / 176 expected findings. **8 false alarms.** | 75 / 85 (88%). 78 / 85 flag-level. 165 / 176 findings. 0 false alarms. **Tuned: not independent.** |
| `demo-workspace/ground-truth.json`: 92 expected findings and 13 look-alikes across the 7 sample files. | No. Written alongside the engine. | 92 / 92, with 1 unexpected finding. | 92 / 92. 0 unexpected. 0 of 13 look-alikes flagged. |
| `tests/variants.json`: 40 reworded statements against a second fact sheet. | No. Tuned over two rounds. | 27 / 40 | 40 / 40 |
| `demo-workspace/posters/ground-truth.json`: 13 expected findings and 1 look-alike on four event posters. | No. Written by hand before the first run, then tuned. | 8 / 13 (all 7 clock times right; all 5 dates on the posters missed) | 13 / 13 |

Read these numbers with care:

- **The only independent number is the holdout first run: 27% of unseen passages fully right, with 8 false alarms.** It is recorded once in `docs/samples/holdout-first-run.json` and never overwritten. That run had the fixes for the three earlier weaknesses and clock-time support in it, and nothing else.
- The main cause was one assumption: plans were only recognised when written as "the X plan". All four holdout fact sheets say "Fleet Pro costs…" or "A Hot Desk membership costs…", so no plans were drafted and most comparisons had nothing to compare with. Other causes: prices per vehicle or per head, limits counted in things other than users and storage, plain-text tables, shortened event names ("the Forum"), and a heading glued to the first sentence under it.
- Those were fixed as general rules, and the holdout now scores 88%. **That figure is tuned on the holdout and must not be quoted as validation.** The holdout file itself was never edited. Expect accuracy on new documents to sit somewhere between the two figures, and closer to the lower one when the fact sheet is written in an unusual style.
- All sets are small and in English only. No test covers real customer documents.

### What still fails on the holdout

Ten passages. No false alarms; every miss is a statement the engine did not flag or check.

| Kind | Example | What happens |
| --- | --- | --- |
| Price whose plan is only in the previous sentence | "…Fleet Pro comes to $320 a vehicle per year. Prefer month-to-month? That's $35 per vehicle each month." | The $35 is not checked. |
| Answer to its own question | "Fuel card integration? You'll get that on Fleet Pro." | Not read. |
| A thing named differently from the fact sheet | "The old Driver app" for "the legacy Routelark Driver app"; "API v1" for "Version 1 of the Pawledger API" | Not matched, so not checked. |
| A superseded date | "originally planned for 30 November 2026 and has moved to 28 February 2027" | Neither date is checked. |
| A wrong opening date | "Riverside opens on 2 March 2027." | Missed. |
| Foreign-currency price after another product's price | "…sells for $85. In Europe, Grower costs €79 per month." | Not reported as insufficient evidence. |
| Unlabelled last time in a list | "doors 8:30 AM, opening session starts 9 AM CT, close 5 PM" | "close 5 PM" is not read as the end time. |
| Bare date line under an all-capitals title in a text file | "WINTER OPEN HOUSE / 23 January 2027" | The date is not checked (the time is). |
| Plan carried from a discount sentence | "…save £258 a year on Clinic. Pawledger costs £129 per month." | Checked against Clinic and verified; the holdout expected insufficient evidence. |

### Clock times

Supported for text, HTML and PDFs with a text layer. See `tests/hardening.test.ts`.

- "10 AM", "10:00 AM", "10.00 a.m.", "10am", "10:00", "17:00", "noon" and ranges ("10–11:30 AM", "10:00 – 17:00") are read. A bare "10:00" is accepted as 10 AM or 10 PM, whichever the approved fact says.
- A time is compared only with the same event, the same kind (start, end or doors) and the same day. A different event's time is checked against that event's own facts. A different day gives `insufficient_evidence`.
- Time zones are never converted. A different zone gives `insufficient_evidence`, not a conflict, even when the two would be the same moment.
- Agenda items ("keynote at 11 AM", "lunch at 1 PM"), last year's times and "moved from 11 AM" wording are left alone.
- An unlabelled single time ("Summit, 14 May, 11 AM") is taken as the start time, and the finding says so.
- **Not supported: photos or scans of posters.** There is no OCR; they come back as `ocr_required`.

### Other known limits

- **Scanned PDFs and images.** No OCR. They are reported as `ocr_required`.
- **PDF layout.** Text is rebuilt from PDF.js text items line by line. Multi-column pages and tables in PDFs may be read in the wrong order.
- **Tables.** HTML tables and plain-text tables with `|` separators are read with their column headers.
- **Naming.** A plan, feature or event must be written much as the approved facts write it. Shortened event names are accepted only when they point to one event. Synonyms ("old" for "legacy") are not understood.
- **Discounts.** A price in a clause that mentions a discount, promotion, coupon, student or non-profit rate, or an introductory period is skipped, not checked. A genuinely wrong standard price in such a clause is therefore missed. This is deliberate: it avoids false alarms.
- **Implied features.** "Team customers get custom roles" is read. Hedged or conditional wording ("can get … as an add-on", "will get", "if they upgrade") is skipped.
- **Number words.** One to ninety-nine, hundred and thousand. Not "a dozen" or "a couple of".
- **Hidden HTML.** Text hidden with CSS or the `hidden` attribute is read and checked like visible text, because it still ships to customers and search engines. Scripts, styles, comments and `<template>` are not read.
- **Cross-sentence reference.** A plan is carried from the previous sentence or the nearest heading. "Team is half that" is not read at all.
- **Arithmetic.** Only per-month × 12 = per-year. No discounts, taxes, bundles, totals or currency conversion.
- **Relative dates.** "next Friday" or "in two weeks" are not read. Dates without a year are matched on day and month.
- **Fact drafting.** `extractApprovedFacts` is a draft for a human to review. It reads the same patterns as the scanner, so a fact sheet written in an unusual style will give fewer facts. The holdout first run shows how much this matters.
- **Questions.** `verifyAnswer` understands price, limit, feature, support-response, date and time questions about things named in the approved facts. Anything else is refused.
- **Word and other formats.** `.docx`, `.pptx` and images are reported as `unsupported`.
- **Node.** The bundle in `dist/` is built for browsers. Text and HTML work in Node; PDF ingestion from the built bundle does not.

### Speed

Measured in Chrome on an Apple-silicon laptop, from the built bundle: sample workspace (7 files, 2 PDFs) ingests in about 0.2–0.5 s and scans in 1–20 ms; a re-scan after a fact edit takes 1–7 ms. A 560 kB text file with nothing checkable scans in well under 3 s (asserted in the tests).

## Recommended demo inputs

1. **Opening hook, three posters.** `getPosterWorkspace()` (or `getPosterFiles()` to show uploads) gives an approved event brief and four one-page poster PDFs. Poster A is correct. Poster B says "Starts 11 AM" (approved: 10 AM). Poster C says "Doors 9:30 AM" (approved: 9 AM) and writes the correct times as "10:00 – 17:00". Poster D is a different event at 11 AM and must stay green. **Print these same PDFs and upload the PDF files.** Do not photograph the printed posters: there is no OCR. If the pitch must start from photos, use the PDFs on screen and the prints as props.
2. **Main story.** `getDemoWorkspace()`: the outdated Growth price on brochure page 6, with the launch-era price on page 5 staying "historical".
3. **Live pricing challenge.** Edit the Growth monthly fact to any number the judges call out. Four findings in three documents flip from verified to conflict, the two outdated ones keep their status with a new correction, the historical prices do not move, and finding ids stay the same. Apply the corrections and ask the suggested question again to show the corrected documents being cited as working copies.
4. **Avoid on stage:** uploading an unseen fact sheet from the audience. Fact drafting is the weakest step (see the holdout first run). If you must, show the drafted facts and correct them by hand before scanning.

## What was not built

- **Transformers.js was not integrated or evaluated.** The brief allowed it only if it measurably improved accuracy on ordinary laptops. There was no measurement, so it is not in the engine and nothing here claims to use it. The naming misses on the holdout ("old" for "legacy") are the natural place to try it: as a way to *suggest candidates* for a reviewer, never as proof of a contradiction.
- **promptfoo was not used.** There are no prompts or model outputs to evaluate. Accuracy is measured with Vitest against the datasets above.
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
