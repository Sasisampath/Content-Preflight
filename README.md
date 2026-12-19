# Content Preflight

Open the fictional Tessera Relay workspace or upload PDF, HTML and text documents. Pick the authoritative document, review the extracted facts, and scan. Select an asset in the impact map to inspect the source text, review a correction and re-scan. The answer checker cites its evidence or explains why it cannot answer.

The workspace processes documents locally in the browser. It compares prices, event dates and times, plan features, limits and support response times. Scanned pages require OCR outside this application. HTML and text downloads contain the corrected working copy. PDF downloads are patches with page references. The original PDF stays intact.

## Two demonstrations

Open the site and choose **Live demo**.

- **Event Poster Challenge.** Four fictional event posters and one approved event brief. Two posters give the wrong time. A third poster shows the same hour for a different event and is left alone, with the reason shown.
- **Enterprise Content Audit.** Seven fictional sales and support documents checked against an approved fact sheet. Change the approved Growth price and see which statements fall out of date, correct one, and ask the question again.

You can also choose **Upload documents** and use your own PDF, HTML or text files. The files for both demonstrations are in `presentation-kit/digital/`.

## Three roles

- **Gemini sees.** It reads images and scans into text, and compares a new image with an approved reference.
- **The engine verifies.** Fixed rules compare prices, dates, times, limits, features and response times with the approved source, in the browser. No model takes part.
- **OpenAI judges meaning.** It reports where wording changes what the approved source says, explains findings, and words replies.

A model never changes an engine status. Its quotes are checked against the documents, its rewordings and replies are checked by the engine, and every AI finding is shown apart and marked for human review. See `presentation-kit/5-ai-roles.md`.

## One workflow

Add an approved reference, add content to verify, press **Run preflight**. The app picks the checks the content calls for (fixed rules, meaning, visuals), says which will run, shows each one reporting, and ends with one publication-readiness verdict that counts rule findings and unsettled AI findings alike. A short introduction led by Pip is offered on the first visit and can be skipped.

Supported files: PDF with a text layer, PowerPoint `.pptx` (slide text and slide numbers only), HTML, plain text, pasted text; and, with the Gemini key, PNG, JPEG and WebP images.

## Brand and interface

The visual brand is **preflight.** with the line "Create freely. Publish confidently." The approved logo and icon are in `dist/brand/`. Pip, the companion, is the `cube` character from Page Mascot shown from its original sprite sheets (`dist/brand/pip/`); every state can be tried at http://127.0.0.1:4177/pip-playground.html. The introduction uses Preline's Stepper plugin, and headings use Fraunces. All of it is hosted locally; licences are listed in `THIRD-PARTY-NOTICES.md`.

The redesigned workspace appears when the app is run with `npm start`. The static build (no local server) keeps the earlier labels and has no introduction.

## Brand guidelines

**Brand guidelines** in the sidebar lets you give Pip a reference for how your brand looks and sounds: import a DESIGN.md (Google's format), a PDF or a plain-text guide, add approved logos, and edit colours (HEX), fonts, tone, terminology, prohibited phrases and design rules. Nothing is used until you press **Save approved guidelines**; revisions are kept, in your browser only. Pick a saved brand when you start an audit (it is optional) and the findings gain a **Brand consistency** tab.

- DESIGN.md is read by `@google/design.md`, deterministically. OpenAI reads rules out of prose and every extracted term must appear in the document.
- Colours are **measured** from the pixels with Sharp and Color.js (CIEDE2000), never guessed by a model; photographs are not judged.
- Gemini compares logos and reports visible departures from written rules, with evidence regions. OpenAI reviews tone and meaning. Both are labelled AI-assisted and need a person.
- Exact wording rules (prohibited phrases, terms to avoid, the brand's spelling) are deterministic.
- Not claimed: typeface identification from images (always unconfirmed), brand inspection of PDF or PowerPoint pages (only image files are inspected). Not built: website import (BrandMD), Design Pact, Vale.

A fictional brand to try is in `dist/samples/brand/`; the demonstration script is `presentation-kit/6-brand-demo.md`.

## Website, accounts and deployment

`/` is the marketing page (the Onda template by 8B, adapted; see `THIRD-PARTY-NOTICES.md`). `/signup`, `/login`, `/forgot-password` and `/reset-password` use Supabase Auth; `/app` is the protected workspace. With Supabase configured the model endpoints require a signed-in, email-confirmed account. See `DEPLOY.md` for the Vercel and Supabase setup, limits and protections.

## Run it

```bash
npm ci
npm ci --prefix packages/preflight-engine
cp .env.example .env.local   # then put your two keys in .env.local
npm run smoke                # asks each provider once
npm start                    # http://127.0.0.1:4177
```

`.env.local` is ignored by Git and read only by the local server (`server.mjs`); keys never reach the browser. Without keys the app still runs: the two demonstrations and your own PDF, HTML and text files work, and the model features are shown as off.

## Test

```bash
npm test                              # 10 model assertions + 22 brand assertions
npm run test:server                   # model-output checks and the sign-in gate (no network)
npm run test:auth                     # sign-up, confirm, login, logout, reset, per-account data (stand-in for Supabase)
npm test --prefix packages/preflight-engine   # 57 engine tests
npm run test:browser                  # 22 browser tests, no keys needed
npm run test:models                   # 20 browser tests against the real APIs; needs both keys
```

## Where things are

- `server.mjs`, `server/` — the local server, the two provider clients and the checks on what they return
- `tests-models/` — browser tests that call the real APIs

| Path | What it is |
| --- | --- |
| `dist/` | Landing page source (HTML, CSS, scene and motion scripts). Adapted from the MIT-licensed Lumen template by Vantle. |
| `frontend/workspace.js` | The review workspace that drives the engine. |
| `packages/preflight-engine/` | The rule-based engine, its tests and its [integration guide](packages/preflight-engine/docs/INTEGRATION.md). |
| `presentation-kit/` | Print files, demo script, safe questions, offline plan and limitation sheet. |
| `release-evidence/` | Screenshots of the release and rendered pages of the print files. |
| `public-build/` | Build output. Not committed. |

Limits that matter: no OCR, English only, five kinds of claim, and accuracy on unseen documents well below the demo files. See `presentation-kit/4-judge-limitations.md`.
