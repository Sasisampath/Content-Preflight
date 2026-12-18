# Backup offline demo plan

The engine makes no network calls, and the site now carries its own fonts, libraries, sample documents and PDF worker. Everything it needs is on the laptop. The only things that can fail are the hosted site and the venue network, so each fallback removes one of them.

## What must be on the laptop before you leave

- The repository checkout with `node_modules` installed at the root and in `packages/preflight-engine` (they are, on this machine). Do not run `npm install` at the venue.
- This folder, `presentation-kit/`, including `digital/` and `verify/verified-results.json`.
- The six printed PDFs, plus a spare of poster B.

## Levels, in the order to try them

### Level 0 — the public site (for judges to try)

https://content-preflight.vercel.app needs no account. Give this address to the judges. For your own presentation, prefer Level 1: on a slow venue network the first PDF preview can take a few seconds, and during heavy automated testing the host refused some rapid requests (see `release-evidence/RELEASE.md`). The local copy has neither problem.

### Level 1 — the same product, served from this laptop (present from this)

This is the full product, identical to the public site. From the repository root:

```bash
npm start
```

Then open `http://127.0.0.1:4177`. Start it before the session and leave the tab open. The script in `1-demo-script.md` applies unchanged.

What was checked: the automated browser suite runs both demonstrations against this local server with **every other host blocked**, and asserts that the page requested nothing outside the laptop, that the Geist font and the motion libraries loaded locally, and that PDF pages still render. That passes on desktop and mobile sizes.

What was **not** checked: a rehearsal with Wi-Fi physically switched off. The blocked-network test is a simulation of that. Rehearse once with Wi-Fi off before the day.

**Models and the network.** Gemini and OpenAI need the internet and the keys in `.env.local`. If either is missing, the app shows that model as off and the Event Poster Challenge and Enterprise Content Audit work exactly as before. Do not start demos 3 to 5 in `5-ai-roles.md` without a connection.

### Level 2 — the engine playground

A plain developer page that drives the same engine from source. It is not the product interface; say so if you use it.

```bash
npm --prefix packages/preflight-engine run playground
```

Then open `http://localhost:5184/playground/`.

| Beat | In the playground |
| --- | --- |
| Posters | Under **1. Documents**, use **or upload** and pick the five files in `presentation-kit/digital/event-posters/`. Under **2. Approved facts**, set **Authoritative document** to `halcyon-events-approved-brief.txt`. The scan runs. |
| Audit | Reload the page, then **Load sample workspace**. |
| Price change | Under **2. Approved facts**, change the Growth monthly price. The scan re-runs. |
| Questions | Under **4. Verify an answer**, type a question from `2-safe-questions.md` and press **Verify**. |
| Correction | On a finding, **Approve correction (working copy + patch)**. |

### Level 3 — a terminal

If no browser page will load. This shows the price-change beat only, as text.

```bash
node packages/preflight-engine/examples/live-fact-edit.js
```

It changes the Growth price to $57 and prints each statement that flips, with its correction. It reads the text and HTML sample files only: the built bundle cannot read PDFs in Node, so the brochure does not appear. Say that if you use it.

### Level 4 — paper and the recorded results

If the laptop fails.

- Run beat 1 with the printed posters and brief. Ask the audience which poster is wrong, then read the two conflicts from the table in `1-demo-script.md`.
- Run beat 2 from brochure pages 5 to 9 using the same table.
- Describe beat 3 and state the recorded result: four statements in three documents flip, history does not move.
- Say plainly: "This is a recording of what the engine returned on these exact files, not a live run." The record is `verify/verified-results.json`; screenshots of the real interface are in `release-evidence/screenshots/`.

## Rules for any fallback

- Use only the files in `digital/`. They are the printed files.
- Tell the judges which level you are on. Do not present the playground as the product, or recorded results as live.
- If a result on screen differs from the script, read out what is on screen. Do not explain it away.

## Five-minute check on the day

1. Wi-Fi off.
2. `npm start`, open `http://127.0.0.1:4177`. The landing page should show its animated background and the Geist typeface.
3. **Live demo** → **Event Poster Challenge** → **Scan documents**. Expect "2 findings need review.", posters B and C in conflict, A and D verified.
4. **Close ×** → **Enterprise Content Audit** → **Scan documents**. Expect "11 findings need review."
5. Set **Growth monthly price (USD)** to 57 → **Update price and re-scan**. Expect "4 findings changed status".
6. Wi-Fi back on if you are presenting from the public site.
