# Technical limitation sheet

For judge questions. Short, true answers. Figures are from the engine at commit `3ba2608`; details are in `packages/preflight-engine/README.md`.

## The one-line version

It is a deterministic rule engine that checks five kinds of statement (prices, plan limits, feature availability, support response times, dates and clock times) against facts a human approved. It is fast, explainable and conservative. It is narrow, English-only, and it misses things that are worded unusually.

## Is this AI?

No. No language model, no embeddings, no API calls, no semantic similarity. Every finding comes from a written rule and quotes the exact text it matched. We call it "rule-based" in the product and in the result data (`method`).

**If asked why not:** a contradiction finder that is sometimes wrong in ways nobody can explain is worse than none. A model could later *suggest* candidates for a human to review. It should not be the judge.

## How accurate is it?

| Test | Result | How to describe it |
| --- | --- | --- |
| Blind holdout, first run: 85 passages about 4 products the engine had never seen, written by a separate agent with no access to the engine, answers frozen beforehand | **23 of 85 fully correct (27%). 8 false alarms.** | The only independent number. |
| Same holdout after fixing the general causes | 75 of 85 (88%). 0 false alarms. | **Tuned.** Not validation. |
| Sample workspace (the demo files) | 92 of 92 | Written alongside the engine. Shows the pipeline works on these files, nothing more. |
| Event posters | 13 of 13 now; 8 of 13 on first run | Also tuned. |

**Say:** "On documents it has never seen, expect somewhere between those two figures. The demo files are ones it handles well, and we chose them for that reason."

**Why the first run was low:** the engine assumed plans are written as "the X plan". The unseen fact sheets wrote "Fleet Pro costs…", so no plans were recognised. That is fixed, but it shows how sensitive rules are to phrasing.

## What it cannot do

| Area | Limit |
| --- | --- |
| Images and scans | No OCR. A photo of a poster or a scanned PDF is reported as "OCR required". This is why we upload the PDF files. |
| File types | PDF with a text layer, HTML, plain text and Markdown. Word, PowerPoint and images are reported as unsupported. |
| PDF layout | Text is rebuilt line by line. Multi-column pages and tables inside PDFs can be read in the wrong order. |
| Naming | A plan, feature or event must be written much as the approved facts write it. "The old Driver app" is not matched to "the legacy Driver app". |
| Claim types | Only the five listed above. Not warranties, legal terms, product descriptions, statistics or testimonials. |
| Language | English only. |
| Arithmetic | Monthly × 12 = yearly, and nothing else. No discounts, taxes, bundles or totals. |
| Currencies | Never converted. A euro price against a dollar fact is "insufficient evidence". |
| Time zones | Never converted. A different zone is "insufficient evidence", even if it is the same moment. |
| Discounts | A price in a sentence about a discount, promotion or student rate is skipped. A wrong standard price inside such a sentence is missed. Chosen to avoid false alarms. |
| Relative dates | "Next Friday" and "in two weeks" are not read. |
| Questions | Only price, limit, feature, support, date and time questions about a named plan or event. Everything else gets "insufficient evidence". |
| Approved facts | Drafted from the document you choose, for a human to review. This is the weakest step: an unusually written fact sheet yields fewer facts. |

## Questions likely to come up

**"Does it fix the PDF?"** No. It keeps a corrected working copy of the text and exports a patch listing page, old text and new text. The original file is never changed, and the interface says so. Someone still has to update the design file and reprint.

**"What happened when you changed the price?"** The approved fact changed. The re-scan compared every statement about that fact again. Finding ids are derived from the statement, not the fact's value, so the same findings changed status in place. Statements about past prices are tied to their own dated fact and did not move.

**"Why did it refuse to answer after the price change?"** An answer is only given when a document states the approved value. Right after the edit, none did. It will not cite a source that does not say what the answer says.

**"Can a document trick it?"** A document cannot instruct it, because there is no instruction channel: text is only ever parsed for claims. Wording addressed to AI systems is flagged as an embedded instruction. Hidden HTML text is read and checked like visible text, since it still ships to customers and crawlers. A document *can* still fool it by stating a false claim in the authoritative document, which is why approved facts are reviewed by a person.

**"What about the hidden AI instruction in the help article?"** It is flagged, and the $29 inside it is reported as a conflict. One wart: the proposed correction only swaps the number and leaves the instruction sentence in place. The right fix is to delete the line, which a reviewer can do with their own wording.

**"Does it scale?"** The sample workspace, 7 files with a 12-page PDF, ingests in roughly 0.2 to 0.5 seconds and scans in about 1 to 20 ms in the browser. A re-scan after a fact edit takes a few milliseconds. It has not been tested on hundreds of documents or on very large PDFs.

**"Where does my data go?"** Nowhere. The engine runs in the browser tab, makes no network calls and stores nothing.

**"Have real companies used it?"** No. All test data is fictional. No real customer documents have been run through it.

**"Is the demo rigged?"** The demo files are ones we wrote and know it handles. Two things are not staged: the price in beat 3 is whatever number you call out, and the engine computes every result live from the uploaded files. No finding or answer is stored in advance. We also publish the blind first-run score, which is not flattering.

## Wording to use and to avoid

| Say | Do not say |
| --- | --- |
| "rule-based", "deterministic" | "AI-powered", "understands" |
| "checks against approved facts" | "knows the truth" |
| "corrected working copy and a patch" | "fixed the PDF" |
| "insufficient evidence" | "couldn't find it" or "no problems" |
| "27% blind, 88% after tuning" | "88% accurate" |
