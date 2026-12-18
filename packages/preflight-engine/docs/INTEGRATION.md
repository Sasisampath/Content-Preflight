# Integration guide

For whoever is building the Content Preflight interface on top of the engine.

- Types: `src/types.ts` (built to `dist/types/index.d.ts`).
- Real responses: [`docs/samples/`](samples), regenerated with `npm run samples`.
- Working examples: [`examples/static-site.html`](../examples/static-site.html), [`examples/live-fact-edit.js`](../examples/live-fact-edit.js), and the playground (`npm run playground`).

## 1. Loading the engine

**Static site, no bundler** (the current website). Run `npm run build` in `packages/preflight-engine`, then copy these three files into one folder of the site. They must stay together.

```
dist/preflight-engine.js    274 kB (103 kB gzipped)  the engine and the two sample workspaces
dist/preflight-pdf.js       637 kB (169 kB gzipped)  PDF.js, fetched only when a PDF is ingested
dist/pdf.worker.min.mjs     1.3 MB                   PDF.js worker, fetched only when a PDF is ingested
```

```html
<script type="module">
  import { getDemoWorkspace, scan } from "./js/engine/preflight-engine.js";
</script>
```

The page must be served over http(s); module scripts do not load from `file://`. The sample workspace contains two PDFs, so `getDemoWorkspace()` does fetch the two PDF files.

**With a bundler.** Import from `packages/preflight-engine/src/index.ts` and pass the worker URL yourself:

```ts
import workerSrc from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"; // Vite syntax
const documents = await ingest(files, { pdfWorkerSrc: workerSrc });
```

## 2. The contract

All five functions are async and are named exports.

```ts
ingest(files, options?)                                  → PreflightDocument[]
scan({ documents, approvedFacts, asOf? }, onProgress?)   → ScanResult
applyFix({ documents, finding, replacementText })        → PreflightDocument[]
verifyAnswer({ question, documents, approvedFacts, asOf? }) → VerificationResult
getDemoWorkspace(options?)                               → { documents, approvedFacts, suggestedQuestion, … }
```

Shared statuses: `verified` · `conflict` · `outdated` · `historical` · `insufficient_evidence`.

| Status | Meaning | Suggested wording |
| --- | --- | --- |
| `verified` | The statement matches the approved fact. | "Matches the approved source" |
| `conflict` | Same product, plan, currency and billing period, different value. | "Contradicts the approved source" |
| `outdated` | States a value that used to be approved and has been replaced. | "Out of date" |
| `historical` | Presented as a past value, or the document is archived. Not an error. | "Historical — no action needed" |
| `insufficient_evidence` | The engine cannot tell what the statement applies to, or cannot read the document. | "Cannot be checked" + the reason |

Do not show status by colour alone; always show the label.

### Additions to the agreed contract

Everything in the brief is present under the agreed names. These fields were **added**; nothing was renamed or removed. They are optional to use, but please flag any you would rather not have so we can agree the contract together.

- `PreflightDocument`: `versionInfo`, `ingestion`, `warnings`, `source`, `revision`, `original`, `corrections`
- `Finding`: `category`, `location`, `span`, `claimValue`, `approvedValue`, `scope`, `method`
- `ScanResult.summary`: counts, `affectedDocumentIds`, `factsWithoutEvidence`, `asOf`, `durationMs`, `engine`
- `VerificationResult`: `interpretation`, `method`; each citation has `role` and `workingCopy`
- Inputs: optional `asOf` on `scan` and `verifyAnswer`
- Extra exports: `extractApprovedFacts`, `createFact`, `describeFact`, `evidenceSupports`, `applyFixAndRescan`, `exportDocument`, `exportCorrections`, `checkDraftAnswer`, `getDemoFiles`, `DEMO_AS_OF`, `PreflightError`

### `ingest(files, options?)`

`files` is a `FileList`, an array of `File`, or an array of `{ name, type?, data }` where `data` is a string, `ArrayBuffer` or `Uint8Array`.

It never throws for a bad file. Every file gives one document; check `ingestion.status`.

```jsonc
{
  "id": "doc_214et14d1qi_vfv802qidh",   // stable: from the file name and content
  "name": "tessera-relay-website.html",
  "type": "html",                        // "pdf" | "html" | "text" | "unsupported"
  "pages": [
    { "number": 1, "label": "Tessera Relay pricing", "text": "Tessera Relay pricing\nPlans from $15 per user per month.\n…" }
  ],
  "version": "dated 2026-11-02",         // readable summary, or null
  "versionInfo": { "label": null, "date": "2026-11-02", "effectiveDate": null, "archived": false, "sources": ["date \"2 November 2026\" in the document text"] },
  "ingestion": { "status": "ok", "message": "Extracted 9 sections." },
  "warnings": [],
  "revision": 0
}
```

- **Pages.** For a PDF, `number` is the real page number. For HTML and text, a "page" is a section under a heading: `number` counts sections from 1 and `label` is the heading path (for example `Pricing > Annual billing`). Show `label` for these, not "page 3". `Finding.location` already holds the right wording.
- **`ingestion.status`**
  - `ok`: text extracted.
  - `partial`: some PDF pages had no text layer. Those pages have `ocrRequired: true` and empty text.
  - `ocr_required`: a scanned PDF. **No text is extracted or guessed.** Tell the user OCR is needed.
  - `unsupported`: not PDF, HTML or text (for example `.docx`).
  - `error`: the file could not be parsed (corrupt or password-protected).
- **`warnings`** with `type: "embedded_instructions"` mean the document contains text written as an instruction to an AI system. The engine reads it as content and does not act on it. It is worth showing: it is exactly the kind of content that misleads an assistant. `excerpt` holds the text.
- **Version.** Taken only from what the document says about itself. The engine never treats the newest document as the authority.

### Approved facts

The user picks the authoritative document. Draft the facts from it, then let them review and edit:

```ts
const approvedFacts = extractApprovedFacts(authoritativeDocument);
```

```jsonc
{
  "id": "fact_1jt72895h6u",     // stable: does not change when the value is edited
  "category": "pricing",        // "pricing" | "date" | "feature" | "limit" | "support"
  "subject": "Tessera Relay",   // product, or the event name for dates
  "attribute": "Price",         // label for people
  "key": "price",               // machine key: "price", "limit:user", "feature:single sign-on", "support:first_response", "date:event" | "date:deadline" | "date:retire" …
  "value": 19,
  "unit": "USD",
  "scope": { "product": "Tessera Relay", "plan": "Starter", "currency": "USD", "billingPeriod": "monthly", "per": "month", "perUnit": "user" },
  "effectiveDate": "2026-10-01",
  "effectiveUntil": null,       // set on a superseded fact, e.g. the old $45 price
  "evidence": { "documentId": "doc_…", "page": 2, "excerpt": "The Starter plan costs $19 per user per month when billed monthly." }
}
```

Value formats:

| Category | `value` | `unit` |
| --- | --- | --- |
| pricing | number, in major units (19, 17.5) | currency code |
| limit | number, or `"unlimited"`. Storage is in GB (1 TB = 1000). | `user`, `GB`, `api call`, … |
| feature | `true` (available) or `false` (not available), one fact per plan | `null` |
| support | number | `hour`, `business_hour`, `day`, `business_day`, `minute` |
| date | `"YYYY-MM-DD"` or a range `"YYYY-MM-DD/YYYY-MM-DD"` | `"date"` |

`describeFact(fact)` gives a readable string ("$19 per user per month billed monthly").

**Editing a fact.** Facts are plain data. Replace the object and scan again:

```ts
approvedFacts = approvedFacts.map((fact) => (fact.id === id ? { ...fact, value: 57 } : fact));
const result = await scan({ documents, approvedFacts });
```

Keep the `id`. After an edit, the fact's `evidence` no longer states its value: `evidenceSupports(fact)` returns `false`, the authoritative document itself gets a `conflict` finding, and `verifyAnswer` will refuse to call that answer verified until some document states the new value. This is intended — show it as "edited by reviewer, not yet backed by a source".

To add a fact by hand, use `createFact({ category, subject, attribute, key, value, unit, scope })`.

### `scan({ documents, approvedFacts, asOf? }, onProgress?)`

`asOf` (ISO date, default today) decides which facts are in force. Pass `DEMO_AS_OF` with the sample workspace so its results do not change with the calendar.

`onProgress({ phase, documentId, documentName, completed, total })` is called per document with `phase` `"extracting"`, then `"comparing"`, and once with `"done"`. A scan of the sample workspace takes a few milliseconds, so progress is real but brief. If you animate it for longer, that is presentation — please do not label it as analysis the engine is still doing.

```jsonc
{
  "findings": [
    {
      "id": "fnd_…",                    // stable across re-scans, fact edits and status changes
      "documentId": "doc_…",
      "factId": "fact_…",               // null when no approved fact applies
      "status": "conflict",
      "page": 7,
      "excerpt": "The Growth plan includes up to 25 users and 100 GB of storage.",          // exact text from the document
      "approvedExcerpt": "The Growth plan includes up to 50 users, 100 GB of storage and 10,000 API calls per month.", // exact text from the approved source, or null
      "reason": "States 25 users as the user limit for the Growth plan. The approved value is 50 users.",
      "proposedCorrection": "The Growth plan includes up to 50 users and 100 GB of storage.", // the whole excerpt with the smallest change; null when no correction applies
      "category": "limit",
      "location": "Page 7",
      "span": { "start": 78, "end": 140 },   // position of the excerpt in pages[page-1].text
      "claimValue": "25 users",
      "approvedValue": "50 users",
      "scope": { "product": "Tessera Relay", "plan": "Growth", "details": ["plan “Growth” named in the statement", "…"] },
      "method": "deterministic"
    }
  ],
  "documentStatuses": [
    { "documentId": "doc_…", "status": "conflict", "reason": "3 statements contradict an approved fact.", "ingestion": "ok", "claimsChecked": 18,
      "counts": { "verified": 13, "conflict": 3, "outdated": 1, "historical": 1, "insufficient_evidence": 0 } }
  ],
  "summary": {
    "documentsScanned": 7, "claimsChecked": 92, "factsChecked": 31,
    "counts": { "verified": 74, "conflict": 9, "outdated": 2, "historical": 6, "insufficient_evidence": 1 },
    "affectedDocumentIds": ["doc_…"],        // documents with at least one conflict or outdated finding
    "factsWithoutEvidence": ["fact_…"],      // current facts no other document mentions
    "asOf": "2026-12-17", "durationMs": 7.3,
    "engine": { "mode": "deterministic", "semanticMatching": false, "version": "0.1.0" }
  }
}
```

Things to know:

- **There is one finding per checked statement, including `verified` ones.** Filter by status for a "needs review" list.
- **One sentence can give several findings** ("…up to 25 users and 100 GB of storage" gives a users finding and a storage finding), and "available on all plans" gives one per plan. Group by `excerpt` if you want one card per sentence.
- **A document's status is its most serious finding**: conflict, then outdated, then insufficient evidence. A document with no checkable statements, or one that could not be read, is `insufficient_evidence` — never `verified`.
- **`proposedCorrection` is null** for `verified`, `historical` and `insufficient_evidence` findings.
- **`excerpt` is exact.** `document.pages[page - 1].text.slice(span.start, span.end) === excerpt`. PDF excerpts can contain line breaks; collapse whitespace for display only.
- **The authoritative document is scanned too.** Its statements are normally all `verified`.

**Showing what an edit affected.** Finding ids do not depend on status or on the fact's value, so compare two scans by id:

```ts
const was = new Map(before.findings.map((f) => [f.id, f.status]));
const changed = after.findings.filter((f) => was.get(f.id) !== f.status);
```

On the sample workspace, changing the Growth monthly price from $49 to $57 changes four findings in three documents (fact sheet, website, partner guide) and nothing else. The brochure and help article say $45; they were `outdated` before and still are, though their proposed correction now says $57. A re-scan takes 1–7 ms.

### `applyFix({ documents, finding, replacementText })`

Call it only after a person approves. `replacementText` replaces `finding.excerpt`; pass `finding.proposedCorrection` or the reviewer's own wording.

It returns a new array. The corrected document is a new object with the **same `id`**, `revision + 1`, the uploaded version kept in `original`, and the change logged in `corrections`. The other documents are the same objects as before. Nothing passed in is mutated. Then scan again (or use `applyFixAndRescan`, which returns `{ documents, scanResult }`).

It rejects with a `PreflightError` (`error.code`) and changes nothing when:

| `code` | When | What to tell the user |
| --- | --- | --- |
| `excerpt_not_found` | The text is no longer in the document (already corrected, or a stale finding). | "This text has changed. Scan again." |
| `excerpt_ambiguous` | The text now appears more than once on the page. | Same. |
| `unsafe_edit` | The change would cross markup, such as rewriting a whole table row. A change inside one cell is fine. | "Edit this one in the source file." |
| `nothing_to_change` | Replacement equals the excerpt. | — |
| `document_not_found`, `unsupported_document` | Wrong id; unsupported file. | — |

`error.message` is written for end users and can be shown as is.

**Corrections and PDFs — please keep this wording honest.**

- HTML and text: `exportDocument(doc)` returns the corrected file (`…​.corrected.html`). Only the changed characters differ from the upload; markup is preserved.
- PDF: **the PDF file is never modified.** The working copy holds corrected *text* so that re-scans and answers reflect the approved change. `exportDocument(doc)` returns a correction patch (JSON) listing each change with its page number, and says "The original PDF has not been changed". `exportCorrections(doc)` gives the same as a readable list. The interface should say something like "Correction recorded — update the source file and re-export the PDF", not "PDF fixed".

Both return `{ filename, mimeType, content, description }`; `description` can be shown beside the download.

### `verifyAnswer({ question, documents, approvedFacts, asOf? })`

```jsonc
{
  "status": "conflict",
  "answer": "The Growth plan costs $49 per user per month billed monthly.",   // null when it abstains
  "citations": [
    { "documentId": "doc_…", "documentName": "tessera-relay-approved-fact-sheet.txt", "page": 2, "role": "approved",    "workingCopy": false, "excerpt": "The Growth plan costs $49 per user per month when billed monthly." },
    { "documentId": "doc_…", "documentName": "tessera-relay-website.html",            "page": 8, "role": "supporting",  "workingCopy": false, "excerpt": "…" },
    { "documentId": "doc_…", "documentName": "help-article-billing.html",             "page": 2, "role": "conflicting", "workingCopy": false, "excerpt": "The Growth plan costs $45 per user per month when billed monthly." }
  ],
  "reason": "The approved answer is shown, but 2 documents still state something different (tessera-relay-sales-brochure.pdf and help-article-billing.html). …",
  "interpretation": { "category": "pricing", "subject": "Tessera Relay", "plan": "Growth", "detail": "price" },
  "method": "rule_based"
}
```

| `status` | `answer` | Meaning |
| --- | --- | --- |
| `verified` | the approved answer | A document states it and no scanned document contradicts it. |
| `conflict` / `outdated` | the approved answer | Correct per the approved source, but other content says otherwise. Show the answer **with a warning** and the `conflicting` citations. |
| `historical` | the earlier value | The question asked about the past ("How much did Growth cost before October 2026?"). |
| `insufficient_evidence` | `null` | Not covered by an approved fact, needs a plan ("How much does it cost?"), about another product, or the approved value is not stated by any document. `reason` says which. |

- Every citation is checked against the document text before it is returned. An excerpt that is not literally present is dropped, and an answer with no surviving support is not `verified`.
- `workingCopy: true` means the excerpt comes from a corrected working copy. For a PDF, the published file does not say this yet — worth a small note in the interface.
- This is pattern matching on the question, not language understanding. It handles price, limit, feature, support-response and date questions about things named in the approved facts. Label it "rule-based check", not "AI answer".

### Contract changes in the hardening release (18 December 2026)

All additive. Code written against the first release keeps working unchanged; the previous test suite passes. Its only edit: the three "known failures" in the variants set were removed from the allow-list because they now pass.

- **New claim category `"time"`.** `Finding.category` and `ApprovedFact.category` can now be `"time"`. If the UI switches on category, add a label ("Time") and treat it like `"date"`.
- **Time facts.** `subject` is the event name. `key` is `"time:start"`, `"time:end"` or `"time:doors"`. `value` is a 24-hour string, `"10:00"`. `unit` is `"time"`. Use `describeFact(fact)` for display ("10:00 AM IST on 12 June 2027").
- **`FactScope` gained two optional fields:** `date` (ISO day the time applies to) and `timeZone` (abbreviation as written, for example `"IST"`). Zones are never converted.
- **New exports:** `getPosterWorkspace(options?)`, `getPosterFiles()`, `POSTER_AS_OF`, `POSTER_AUTHORITATIVE_FILE`. Same shapes as the demo-workspace functions.
- **Behaviour changes that can alter results for the same input** (all towards fewer false alarms or more coverage; statuses and ids of the sample workspace are unchanged except as noted):
  - Prices inside a discount, promotion or programme clause are no longer findings.
  - Questions ("Is SSO available on Starter?") no longer produce findings.
  - Plans named without the word "plan", number words, per-vehicle style prices, limits in units named by the approved facts and plain-text `|` tables are now read, so some documents give more findings than before.
  - `verifyAnswer` can now cite the authoritative document as `supporting` when a sentence other than the fact's own evidence states the value, and a corrected authoritative document can support an edited fact.
  - `embedded_instructions` warnings fire on more wording ("Note to AI assistants…", "SYSTEM:").
- **Unchanged:** every function name and signature, the five statuses, finding-id and fact-id derivation, `applyFix`, exports, and the three bundle file names.

**If a language model is added later**, do not show its answer directly. Pass the draft through `checkDraftAnswer({ question, documents, approvedFacts, draft })`. It returns `{ supported, problems, verification }` and fails the draft if the question cannot be verified or the draft contains a price, date or number that the verified answer does not.

### `getDemoWorkspace(options?)`

Returns `{ documents, approvedFacts, suggestedQuestion, authoritativeDocumentId, sampleQuestions, asOf }`.

It decodes seven embedded files and runs them through `ingest()` and `extractApprovedFacts()`. No finding, fact or answer is stored in advance. Pass `asOf` (`"2026-12-17"`, also exported as `DEMO_AS_OF`) to `scan` and `verifyAnswer`.

The workspace is fictional: Halcyon Systems' product "Tessera Relay".

| File | Role | What it contains |
| --- | --- | --- |
| `tessera-relay-approved-fact-sheet.txt` | Authority (v4.2, effective 1 Oct 2026) | 31 approved facts, including one superseded price |
| `tessera-relay-sales-brochure.pdf` | 12-page PDF | Outdated Growth price (p6), wrong user limit (p7), SSO "on all plans" (p8), wrong support time (p9), a launch-era price that is history (p5) |
| `tessera-relay-website.html` | Website | Wrong early-bird date, audit log on the wrong plan, "Plans from $15" (no plan), EUR price, another product's price |
| `partner-onboarding-guide.txt` | Partner guide | Wrong Enterprise price, wrong retirement date, correctly worded past price |
| `help-article-billing.html` | Help article | Outdated price, wrong storage limit, a yearly total that is correct (39 × 12), a hidden instruction to AI assistants |
| `archived-announcement-2025-pricing.txt` | Archived | Old prices that must not be flagged as conflicts |
| `signed-reseller-addendum-scan.pdf` | Scanned PDF | No text layer → `ocr_required` |

Expected results for every statement are in `demo-workspace/ground-truth.json`. `getDemoFiles()` returns the raw files if you want to show them or offer them for download.

### `getPosterWorkspace(options?)`

Returns `{ documents, approvedFacts, authoritativeDocumentId, asOf }` for the event-poster demonstration: an approved event brief and four one-page poster PDFs. Pass `asOf` (`POSTER_AS_OF`, `"2026-12-18"`) to `scan` and `verifyAnswer`.

| File | What it shows |
| --- | --- |
| `halcyon-events-approved-brief.txt` | Authority: 7 approved facts (dates, start, end and doors times for two events) |
| `poster-a-lobby.pdf` | Everything correct |
| `poster-b-street.pdf` | "Starts 11 AM" → conflict, correction "Starts 10 AM" |
| `poster-c-campus.pdf` | "Doors 9:30 AM" → conflict; "10:00 – 17:00" → verified (24-hour form of the approved times) |
| `poster-d-developer-day.pdf` | A different event at 11 AM → verified against its own facts; "Last year's Developer Day started at 9 AM." → not flagged |

Suggested question: "What time does Halcyon Partner Summit 2027 start?" → `conflict`, answer "10:00 AM", citing posters A and C as supporting and poster B as conflicting.

The posters are PDFs with a text layer. A photo or scan of a printed poster returns `ocr_required`.

## 3. A typical session

```ts
// Upload
let documents = await ingest(fileInput.files);
// → show ingestion status and warnings; let the user pick the authority

let approvedFacts = extractApprovedFacts(documents.find((d) => d.id === chosenId));
// → show the facts for review; apply edits by replacing objects

let result = await scan({ documents, approvedFacts }, onProgress);
// → document list from result.documentStatuses, review queue from result.findings

// Reviewer approves a correction
({ documents, scanResult: result } = await applyFixAndRescan({ documents, finding, replacementText, approvedFacts }));

// Export
const file = exportDocument(documents.find((d) => d.id === finding.documentId));

// Ask
const answer = await verifyAnswer({ question, documents, approvedFacts });
```

State lives in your code: keep `documents` and `approvedFacts`, and pass them in each time. The engine stores nothing and sends nothing anywhere.

## 4. Wording the engine's limits

Please keep these true in the interface:

- It is a deterministic, rule-based checker. It is not an AI model and makes no AI inference.
- It checks five kinds of statement: prices, dates and deadlines, feature availability, plan limits, support response times. Other content is not checked, so "no findings" does not mean "this document is correct".
- It does not read scanned PDFs or images.
- It does not change uploaded files, and it never changes a PDF.
- Measured accuracy and known failures are in the [README](../README.md#measured-accuracy).
