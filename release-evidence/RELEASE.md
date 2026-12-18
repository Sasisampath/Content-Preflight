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
| Browser, against the public URL | Best run: 20 passed, 2 failed, 0 skipped. Other runs had 2 to 4 extra intermittent failures — see below |

**The 2 expected failures against the public URL** are one original test on both screen sizes: `workspace.spec.cjs` "upload entry, focus management and workspace recovery". It begins by blocking every `https://` request to prove the page works without outside hosts, which also blocks an https site itself. It passes locally and in CI and was left unchanged.

**Intermittent failures against the public URL.** I ran the suite against production about ten times in half an hour. Different scenarios failed in different runs (a wait timing out, a page load stalling), and each passed when re-run alone (20 of 20 isolated re-runs). Probing the site straight afterwards, 7 of 40 rapid requests for one file returned HTTP 403; six requests five seconds apart, and a later burst of 25, all returned 200. That pattern fits Vercel throttling a burst of automated traffic from one address. I could not capture a response header that confirms it, so treat the cause as likely, not proven. No failure reproduced locally, in CI, or at a normal browsing pace.

What this means for the day: one person using the site is fine. If a whole room opens it at once from one venue network, some loads could be refused. **Present from the local copy (`npm start`) and give the judges the public URL to try afterwards.**

`playwright.config.cjs` now allows longer waits when `PREFLIGHT_URL` is set, because a remote run downloads the 2 MB PDF reader afresh in every test. Local and CI timeouts are unchanged, and no assertion was changed.

## What "offline" means here

`release.spec.cjs` blocks every host except the one serving the page, runs both demonstrations, and asserts that nothing outside was requested and that fonts, motion libraries and PDF rendering still work. That is a simulation in an automated browser. Nobody has yet run the product with Wi-Fi physically switched off.

## Evidence

- `screenshots/desktop`, `screenshots/mobile` — from the local build.
- `screenshots-production/desktop`, `screenshots-production/mobile` — from the public URL.
- `pdf-pages/` — the print files rendered with Poppler: brochure pages 5 to 9, the four posters, the brief.

Screenshot names: 01 landing page, 02 demo entry points, 03–05 Event Poster Challenge (posters, findings, different-event explanation, exact evidence, correction), 06 Enterprise Content Audit and brochure page 6, 07 live price change and abstention, 08 correction and re-scan, 09 sourced and verified answers.
