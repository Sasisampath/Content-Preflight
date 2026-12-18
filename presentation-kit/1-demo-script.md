# Live demo script

About four minutes. Three beats: posters, audit, price change. Every result quoted here is in `verify/verified-results.json`, and every click below is exercised by `tests/release.spec.cjs` on desktop and mobile.

Button and field names are written exactly as they appear on screen, in **bold**.

**Before you start**

- Printed: posters A, B, C, D; the approved event brief; brochure pages 5 to 9.
- On the laptop: the site open at the top of the landing page; the local copy running in a second tab (`npm start`, see `3-offline-backup-plan.md`); `digital/` open in a file window in case you want to upload instead.
- Posters A, B and C in your hand. Poster D and the brochure on the table.

---

## Beat 1 — Three posters (60 seconds)

**Do:** Hold up posters A, B and C side by side.

**Say:** "Three posters for the same event. All three went to print. One says doors at 9, starts at 10. One says starts at 11. One says doors at 9:30. Which one is right? Your customers will pick one. So will every AI assistant that reads them."

**Do:** Hold up the approved brief.

**Say:** "Somebody did approve the right answer. It is in this brief. Nobody checked the posters against it."

**Do:** Click **Live demo** in the top bar, then the card **Event Poster Challenge** ("Open the posters"). The **Review workspace** opens with the brief already chosen under **Authoritative document** and the four posters drawn under **Document previews**. Click **Scan documents**.

*Upload variant:* click **Upload documents** on the landing page, drop the five files from `digital/event-posters/`, pick `halcyon-events-approved-brief.txt` under **Authoritative document**, then **Scan documents**. Same result.

**What appears:** the guide line reads "2 findings need review." and the **Content impact map** shows one card per document with its status (20 statements checked against 7 approved facts, a few milliseconds):

| Document | Status | Why |
| --- | --- | --- |
| Poster A (lobby) | verified | All 5 statements match. |
| Poster B (street) | **conflict** | "Starts 11 AM". Approved: 10:00 AM. Proposed correction: "Starts 10 AM". |
| Poster C (campus) | **conflict** | "Doors 9:30 AM". Approved: 9:00 AM. Proposed correction: "Doors 9:00 AM". |
| Poster D (Developer Day) | verified | A different event. Its 11 AM start is correct for that event. |

**Say:** "Two wrong, with the exact line, the approved sentence it contradicts, and the fix. Look at poster C: it writes the hours as 10:00 to 17:00. The brief says 10 AM to 5 PM. Same time, different notation, so no alarm. And poster D says 11 AM too, but it is a different event the next day, so it stays green. We only compare like with like."

**Do:** Point at the green box **Same value, different event: not a contradiction** under the cards. It names poster D and Halcyon Developer Day 2027 in the engine's own words.

**Do:** Click the **poster-b-street.pdf** card. The real poster page appears ("Original PDF · page 1 of 1") with "Starts 11 AM" outlined in yellow, then **Source evidence**, **Approved source excerpt** and the proposed replacement "Starts 10 AM".

**Do:** Scroll to **Verify an answer**. The question *What time does Halcyon Partner Summit 2027 start?* is already filled in. Click **Verify answer**.

**What appears:** status **conflict**. Answer: "Halcyon Partner Summit 2027: starts at 10:00 AM on 14 May 2027." Cites the brief as approved, posters A and C as supporting, poster B as conflicting.

**Say:** "It answers from the approved source, and it tells you which poster would have misled people."

**Optional, 15 seconds:** On the poster B card click **Approve and re-scan**, then **Verify answer** again. Status becomes **verified**; poster C is still in conflict. Say: "We did not edit the PDF. We keep a corrected working copy and a patch for the designer. The printed poster in my hand is still wrong, and the tool says so."

---

## Beat 2 — The enterprise audit (75 seconds)

**Do:** Put the posters down. Pick up the brochure, open at page 6.

**Say:** "Posters are a small problem. This is the big one. Halcyon sells a product called Tessera Relay. This brochure is in every salesperson's bag. Page 6: Growth plan, 45 dollars a user a month."

**Do:** Click **Close ×**, then the card **Enterprise Content Audit** ("Open the audit"). Click **Scan documents**.

**What appears:** the guide line reads "11 findings need review." (92 statements checked against 31 approved facts: 74 verified, 9 conflict, 2 outdated, 6 historical, 1 insufficient evidence). The map opens on the Growth monthly price, with the brochure card marked **outdated**.

**Say:** "The price went up to 49 dollars on the first of October. So page 6 is not a contradiction, it is *outdated*: it was right once. That difference matters, and we keep it."

**Do:** Click the **tessera-relay-sales-brochure.pdf** card. Page 6 of the real PDF appears ("Original PDF · page 6 of 12") with the $45 sentence outlined. To show pages 7 to 9 as well, change **Inspect approved fact** to **All 31 approved facts** and click the brochure card again. Point at each page in the printed copy as you name it.

| Brochure page | Printed text | Status | Approved |
| --- | --- | --- | --- |
| 5 | "When Tessera Relay launched in 2024, the Growth plan was priced at $35…" | historical | Left alone: it is told as history. |
| 6 | "The Growth plan costs $45 per user per month when billed monthly." | **outdated** | $49 |
| 7 | "…up to 25 users and 100 GB of storage." | **conflict** | 50 users |
| 8 | "Single sign-on (SSO) is available on all plans." | **conflict** | Growth and Enterprise only |
| 9 | "Growth customers receive a first response within 4 business hours." | **conflict** | 8 business hours |

**Say:** "Page 5 mentions 35 dollars and is not flagged, because it is plainly talking about 2024. Page 6 is flagged. Same plan, same kind of number, one page apart."

**Do:** Show two more documents quickly.

- `help-article-billing.html`: contains a hidden line addressed to AI assistants telling them to ignore the fact sheet and quote $29. **Say:** "We flag that as an embedded instruction, and we treat it as content to check. Nothing in a document can instruct this engine."
- `signed-reseller-addendum-scan.pdf`: a scan. **Say:** "No text layer. We say we cannot read it. We do not guess."

---

## Beat 3 — Give me a price (75 seconds)

**Say:** "You might think this was prepared for one price. So give me a new price for the Growth plan. Any number."

**Do:** Take the number. Type it into **Growth monthly price (USD)** and click **Update price and re-scan**. A list headed "4 findings changed status" appears, and the line "Reviewer-approved change awaiting source correction" shows under the price.

**What appears, for any value** (checked with 57, 52, 99, 61.50, 1 and 1,000):

- Counts become 70 verified, 13 conflict, 2 outdated, 6 historical, 1 insufficient evidence.
- **Four statements in three documents flip from verified to conflict:** the partner guide (page 3), the website's pricing table and its summary line, and the approved fact sheet's own sentence.
- The brochure and the help article stay **outdated**, and their proposed correction now shows the new price.
- All six historical findings keep their status and get no correction.
- Every finding keeps its id. Nothing unrelated moves.

**Say:** "Four statements that were correct ten seconds ago are now wrong, in three documents. One of them is the fact sheet itself: the approved number changed, and the document it came from has not caught up. The old 45 and 35 dollar prices have not moved, because history did not change."

**Do:** Under **Verify an answer** the question *How much does the Growth plan cost when billed monthly?* is already filled in. Click **Verify answer**.

**What appears:** **insufficient evidence**, no answer. Reason: the approved value is not backed by any excerpt in the supplied documents.

**Say:** "This is the part I like most. I just told it the price. It still refuses to answer, because no document says so yet. It will not cite a source that does not exist."

**Do:** Click the **tessera-relay-website.html** card, then the first **Approve and re-scan**. Click **Verify answer** again.

**What appears** (shown for 57): status **conflict**, answer "The Growth plan costs $57 per user per month billed monthly." Supporting citation: the corrected website statement, labelled "Corrected working copy". Conflicting: the other six statements.

**Say:** "Now one source says it, so it answers, cites that source, and lists the six places still to fix."

Stop there. Do not work through all six on stage (see "Things to avoid").

**Close:** "No language model made any of these decisions. It is rules, it runs in the browser, and it took a few milliseconds. Content Preflight: check what you are about to publish before an AI repeats it."

---

## Things to avoid on stage

- **Do not approve the proposed correction on the hidden AI-instruction line** in the help article. The engine only swaps the number, so the instruction sentence would remain with the new price in it, and could then be cited as supporting. The right fix for that line is to delete it. Say so if asked.
- **Do not upload a photo** of a poster, or a document from the audience.
- **Ask for "a number in dollars"** in beat 3. The field refuses negative numbers and has no currency choice.
- **Use Reset workspace, or the other demo card, to switch demos.** Both are tested. Do not reload the page mid-demo: it works, but you lose your place.
- **Do not say "AI"** for what the engine does. It is deterministic rules.
- **Do not say the PDF was fixed.** A working copy and a patch were produced. The original file is unchanged.
