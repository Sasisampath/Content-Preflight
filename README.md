# Content Preflight

Open the fictional Tessera Relay workspace or upload PDF, HTML and text documents. Pick the authoritative document, review the extracted facts, and scan. Select an asset in the impact map to inspect the source text, review a correction and re-scan. The answer checker cites its evidence or explains why it cannot answer.

The workspace processes documents locally in the browser. It compares prices, event dates and times, plan features, limits and support response times. Scanned pages require OCR outside this application. HTML and text downloads contain the corrected working copy. PDF downloads are patches with page references. The original PDF stays intact.

## Build and test

Use Node 24 or later. Run these commands from the repository root.

```sh
npm ci
npm ci --prefix packages/preflight-engine
npm run build --prefix packages/preflight-engine
npm run build
npm test
npm test --prefix packages/preflight-engine
npx playwright install chromium
npm run test:browser
```

Serve `public-build/` over HTTP. The frontend copies the three co-located engine modules from the engine distribution. The browser loads PDF.js on demand for ingestion and rendering. The landing page retains the MIT-licensed Lumen template by Vantle and its original time-checking example.

To repeat the browser suite against a running deployment, set `PREFLIGHT_URL` to its URL. The original clock-time upload test runs alongside the PDF, HTML and pricing scenarios. Engine support details and the public contract are in [the integration guide](packages/preflight-engine/docs/INTEGRATION.md).
