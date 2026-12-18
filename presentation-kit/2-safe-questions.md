# Safe demo questions

Type them exactly as written. Each answer below is what the engine at commit `3ba2608` returned for the files in `digital/`, recorded in `verify/verified-results.json`.

A status of "conflict" on an answer means: the answer is the approved one, and at least one document disagrees with it.

## Event posters (`digital/event-posters/`)

| # | Question | Status | Answer | Cites |
| --- | --- | --- | --- | --- |
| P1 | What time does Halcyon Partner Summit 2027 start? | conflict | Halcyon Partner Summit 2027: starts at 10:00 AM on 14 May 2027. | Brief (approved); posters A and C (supporting); poster B "Starts 11 AM" (conflicting) |
| P2 | What time do doors open for Halcyon Partner Summit 2027? | conflict | Halcyon Partner Summit 2027: doors open at 9:00 AM on 14 May 2027. | Brief; poster A (supporting); poster C "Doors 9:30 AM" (conflicting) |
| P3 | What time does Halcyon Partner Summit 2027 end? | verified | Halcyon Partner Summit 2027: ends at 5:00 PM on 14 May 2027. | Brief; posters A and C |
| P4 | What time does Halcyon Developer Day 2027 start? | verified | Halcyon Developer Day 2027: starts at 11:00 AM on 15 May 2027. | Brief; poster D |
| P5 | When does Halcyon Partner Summit 2027 take place? | verified | Halcyon Partner Summit 2027: 14 May 2027. | Brief; posters A, B and C |
| P6 | What time does the after-party start? | insufficient evidence | No answer. | None. Use this to show that it abstains. |

After approving the correction on poster B, P1 returns **verified** with posters A, B (working copy) and C as supporting.

## Enterprise audit (`digital/enterprise-audit/`)

| # | Question | Status | Answer | Cites |
| --- | --- | --- | --- | --- |
| E1 | How much does the Growth plan cost when billed monthly? | conflict | The Growth plan costs $49 per user per month billed monthly. | Fact sheet (approved); partner guide and website (supporting); brochure p6 and help article (conflicting) |
| E2 | How much does the Starter plan cost? | verified | The Starter plan costs $19 per user per month billed monthly, or $15 per user per month billed annually. | Fact sheet; archived announcement, help article, brochure p6 |
| E3 | Is single sign-on available on the Starter plan? | conflict | No. Single sign-on (SSO) is not available on the Starter plan. | Fact sheet; brochure p8 (conflicting) |
| E4 | How many users does the Growth plan include? | conflict | The Growth plan includes up to 50 users. | Fact sheet; partner guide (supporting); brochure p7 (conflicting) |
| E5 | When will Legacy API v1 be retired? | conflict | Legacy API v1: 30 June 2027. | Fact sheet; website (supporting); partner guide (conflicting) |
| E6 | How quickly does support respond to Enterprise customers with a critical issue? | verified | Enterprise customers receive a first response within 1 hour for critical issues. | Fact sheet; partner guide, brochure p9, website |
| E7 | How much did the Growth plan cost before October 2026? | historical | Until 30 September 2026: The Growth plan costs $45 per user per month billed monthly. | Fact sheet |
| E8 | How much does it cost? | insufficient evidence | No answer. "The answer depends on the plan. Ask about one of: Starter, Growth and Enterprise." | None. Shows it asks for scope. |
| E9 | What is the refund policy? | insufficient evidence | No answer. Outside what the engine can verify. | None. Shows it abstains. |

Best three for the stage: **E1** (the headline), **E7** (history is not a contradiction), **E9** (it refuses).

## After the price change (beat 3)

| When | Question E1 returns |
| --- | --- |
| Straight after editing the approved price to any new value | **insufficient evidence**, no answer. No document states the new value yet. |
| After correcting the website's pricing table row (checked with $57) | **conflict**, "The Growth plan costs $57 per user per month billed monthly." Supporting: the corrected website row. Six conflicting citations. |
| After applying every proposed correction for that fact (checked with $57) | **verified**, same answer. This includes the correction on the hidden AI-instruction line, which you should not approve on stage. Without it the status stays **conflict**, because that line still says $29. Stop at the previous row. |

## Do not ask

| Question | Why |
| --- | --- |
| When does early-bird registration close? (in the enterprise audit) | Returns insufficient evidence even though an approved fact exists. The question does not name the event the way the fact does. It looks like a failure. |
| Anything with "it", "that plan" or "the event" | The engine needs the plan or event named in the question. |
| Totals, discounts or currency conversion ("what is it in euros", "for 12 users") | No arithmetic beyond monthly × 12. It abstains. |
| "Why did the price change?", "Which plan is best?" | Not a fact lookup. It abstains. |
| Any question a judge makes up, unless you say first that it may abstain | Only price, limit, feature, support-response, date and time questions about named things are understood. An honest abstention is fine if you have set it up. |
