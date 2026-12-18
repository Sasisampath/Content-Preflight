# Content Preflight — hackathon presentation kit

Everything here is fictional (Halcyon Systems, Tessera Relay) and comes from the engine at commit `3ba2608`, which is the engine integrated into the product on `integration/hackathon-demo`. No engine file or test fixture was changed to make this kit.

## What is in the kit

| Path | What it is |
| --- | --- |
| `print/poster-a-lobby.pdf` … `poster-d-developer-day.pdf` | The four A4 posters. Byte-identical to `getPosterFiles()`. |
| `print/halcyon-events-approved-brief.pdf` | The approved event brief, laid out for A4. Same words as the tested text brief. |
| `print/tessera-relay-sales-brochure.pdf` | The 12-page A4 sales brochure. Byte-identical to the one in `getDemoFiles()`. |
| `digital/event-posters/` | The five files to upload for the poster hook (text brief and four posters). |
| `digital/enterprise-audit/` | The seven files for the enterprise audit. |
| `1-demo-script.md` | The live script, about four minutes. |
| `2-safe-questions.md` | Questions to ask on stage, with the engine's real answers. |
| `3-offline-backup-plan.md` | What to do if the venue network or the main site fails. |
| `4-judge-limitations.md` | Honest answers to hard technical questions. |
- `5-ai-roles.md` — what Gemini, the engine and OpenAI each do, three more demonstrations, and their limits
- `digital/ai-review/` — a fictional approved policy and slide text for the meaning review
| `verify/` | A check that runs the real engine over these files, and its recorded output. |

## Printing

1. Print the six PDFs in `print/` on A4, at 100% scale ("actual size"), single-sided.
2. The posters have a full-colour background. Most office printers leave a white edge of a few millimetres; that is fine. Use a heavier paper if you can, because the ink coverage is high.
3. From the brochure you only need pages 5 to 9 on stage. Page 6 carries the outdated price. Mark it with a sticky note.
4. Write nothing on the posters. What is printed must stay what is uploaded.

**Upload the PDF files, never a photo of the prints.** The engine has no OCR. A photo or scan comes back as "OCR required", which is the correct behaviour and a bad opening.

## The printed files and the digital files are the same files

`verify/kit.test.ts` fails if any poster or the brochure differs by one byte from what the engine ships, or if the printable brief yields different approved facts from the tested text brief.

| Print file | sha256 (first 16 characters) |
| --- | --- |
| `print/poster-a-lobby.pdf` | `c7699ceff584e917…` |
| `print/poster-b-street.pdf` | `5a9e4aeca884fd41…` |
| `print/poster-c-campus.pdf` | `01c1af51ef3f3905…` |
| `print/poster-d-developer-day.pdf` | `0171448c5d14a1bd…` |
| `print/tessera-relay-sales-brochure.pdf` | `87daffb72731bbc7…` |

The printable brief is a new layout of existing words, so it is checked differently: the engine ingests it, drafts the same seven approved facts from it, and reaches the same findings on the four posters when it is used as the authority.

## Re-running the check

From `packages/preflight-engine` (dependencies already installed):

```bash
npx vitest run --root ../../presentation-kit/verify --config ../../presentation-kit/verify/vitest.config.mjs
```

It rewrites `verify/verified-results.json`. Every status, answer, citation and count in the script and the question list was copied from that file, generated on 2026-12-18. If you change any document in this kit, run the check again and update the script from its output before presenting.

## Not in the kit

- The script's clicks are exercised by the browser tests in `tests/release.spec.cjs` (desktop and mobile), not by a person on stage. Rehearse it aloud once with the printed posters in hand.
- Offline use was checked by blocking every other host in an automated browser. That is a simulation. Rehearse once with Wi-Fi physically switched off.
- Rendered images of the print files (brochure pages 5 to 9, the posters and the brief) are in `release-evidence/pdf-pages/`. Brochure body text is 12 pt: readable in the hand, not from across a room. Hold up page 6 and say the number.
