# Release record — 18 December 2026

| | |
| --- | --- |
| Public URL | https://content-preflight.vercel.app (no account needed; checked without credentials) |
| Branches | `integration/hackathon-demo` and `main` point to the same commit |
| Engine | `3ba26084667c1fd09aabefdd563aed63ccf22188`, unchanged |
| Previous production commit (rollback) | `5d03dbe698b64f810faa359a0ccb483ae6bf8582` |

To roll back production without rewriting history: in the Vercel dashboard, open the deployment built from `5d03dbe` and choose "Promote to Production"; or run `git revert` on main.

## Tests

| Suite | Result |
| --- | --- |
| Engine (`npm test --prefix packages/preflight-engine`) | 57 passed, 0 failed, 0 skipped |
| Original model assertions (`npm test`) | 10 passed |
| Browser, local build (`npm run test:browser`) | 22 passed, 0 failed, 0 skipped (11 scenarios × desktop 1366×840 and mobile 390×844) |
| Browser, GitHub Actions on Ubuntu | passed |
| Presentation kit verifier | passed; posters and brochure byte-identical to the engine's files |
| Browser, against the public URL | 20 passed, 2 failed, 0 skipped — see below |

Against the public URL, the 2 failures are one original test on both screen sizes: `workspace.spec.cjs` "upload entry, focus management and workspace recovery". It begins by blocking every `https://` request to prove the page works without outside hosts, which also blocks an https site itself. It passes locally and in CI, and was left unchanged. On the first production run two further scenarios failed on a 5-second wait and a 30-second page load; both passed on four consecutive re-runs, so they are recorded as network timing, not defects.

## What "offline" means here

`release.spec.cjs` blocks every host except the one serving the page, runs both demonstrations, and asserts that nothing outside was requested and that fonts, motion libraries and PDF rendering still work. That is a simulation in an automated browser. Nobody has yet run the product with Wi-Fi physically switched off.

## Evidence

- `screenshots/desktop`, `screenshots/mobile` — from the local build.
- `screenshots-production/desktop`, `screenshots-production/mobile` — from the public URL.
- `pdf-pages/` — the print files rendered with Poppler: brochure pages 5 to 9, the four posters, the brief.

Screenshot names: 01 landing page, 02 demo entry points, 03–05 Event Poster Challenge (posters, findings, different-event explanation, exact evidence, correction), 06 Enterprise Content Audit and brochure page 6, 07 live price change and abstention, 08 correction and re-scan, 09 sourced and verified answers.
