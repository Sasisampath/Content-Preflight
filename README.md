# Content Preflight

Open the fictional Tessera Relay workspace or upload PDF, HTML and text documents. Pick the authoritative document, review the extracted facts, and scan. Select an asset in the impact map to inspect the source text, review a correction and re-scan. The answer checker cites its evidence or explains why it cannot answer.

The workspace processes documents locally in the browser. It compares prices, event dates and times, plan features, limits and support response times. Scanned pages require OCR outside this application. HTML and text downloads contain the corrected working copy. PDF downloads are patches with page references. The original PDF stays intact.

## Two demonstrations

Open the site and choose **Live demo**.

- **Event Poster Challenge.** Four fictional event posters and one approved event brief. Two posters give the wrong time. A third poster shows the same hour for a different event and is left alone, with the reason shown.
- **Enterprise Content Audit.** Seven fictional sales and support documents checked against an approved fact sheet. Change the approved Growth price and see which statements fall out of date, correct one, and ask the question again.

You can also choose **Upload documents** and use your own PDF, HTML or text files. The files for both demonstrations are in `presentation-kit/digital/`.

## Run it

Use Node 24 or later. From the repository root, once:

```sh
npm ci
npm ci --prefix packages/preflight-engine
```

Then, each time:

```sh
npm start
```

Open `http://127.0.0.1:4177`. This builds the site into `public-build/` and serves it from this computer. It needs no internet connection: the fonts, libraries, sample documents and PDF worker are all served locally, and the engine calls no outside service. Set `PORT` to use another port.

## Test

```sh
npm test                                   # 10 assertions on the landing page's small time model
npm test --prefix packages/preflight-engine   # 57 engine tests
npx playwright install chromium            # once
npm run test:browser                       # 22 browser tests: 11 scenarios on desktop and mobile sizes
```

The browser suite builds nothing itself: run `npm run build` (or `npm start`) first. It includes the four original acceptance scenarios unchanged (`tests/integration.spec.cjs`, `tests/workspace.spec.cjs`) and seven release scenarios (`tests/release.spec.cjs`): both demonstrations, uploads from the presentation kit, time zones, switching demonstrations, and a run with every other host blocked to show the site is self-contained. That last one simulates being offline; it is not the same as switching Wi-Fi off.

To repeat the browser suite against a deployment, set `PREFLIGHT_URL` to its URL. The suite saves screenshots in `release-evidence/screenshots/`.

Rebuild the engine bundle only if you change the engine: `npm run build --prefix packages/preflight-engine`.

## Where things are

| Path | What it is |
| --- | --- |
| `dist/` | Landing page source (HTML, CSS, scene and motion scripts). Adapted from the MIT-licensed Lumen template by Vantle. |
| `frontend/workspace.js` | The review workspace that drives the engine. |
| `packages/preflight-engine/` | The rule-based engine, its tests and its [integration guide](packages/preflight-engine/docs/INTEGRATION.md). |
| `presentation-kit/` | Print files, demo script, safe questions, offline plan and limitation sheet. |
| `release-evidence/` | Screenshots of the release and rendered pages of the print files. |
| `public-build/` | Build output. Not committed. |

Limits that matter: no OCR, English only, five kinds of claim, and accuracy on unseen documents well below the demo files. See `presentation-kit/4-judge-limitations.md`.
