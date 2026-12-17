# Content Preflight
An interactive, browser-only concept prototype for the Content, Reimagined! Trust challenge. It adapts the MIT-licensed Lumen landing page template by Vantle (https://github.com/MiddleSugar7000/lumen-saas-landing-page-template). Original CSS and procedural Three.js scene are retained and adapted; see LICENSE.
 
## Scope
The sample workspace scans three fictional Partner Summit snippets for explicit HH:MM AM/PM values. It flags conflicts and ambiguous/missing evidence, previews changes, lets a reviewer approve or manually edit source snippets, and verifies consistency using a deterministic rule-based check. No live AI model, external crawler, PDF parser, authentication, persistence, or external publishing is implemented.

## Run
Serve dist/ using a static HTTP server. Lumen's original dependency versions are loaded from jsDelivr (Three.js, GSAP, ScrollTrigger, SplitText, Lenis). The core sample workspace works without those CDN scripts. Fonts fall back to system sans-serif.

## Test
Run `node test-model.cjs` to execute the deterministic checking engine's assertions.

## Product workspace

On the frontend/product-experience branch, use `npm ci && npm run build` and serve `public-build/`. The landing page opens a native modal for local uploads or the engine's sample workspace. PDF.js and its worker, fonts and character maps are served locally.

The build resolves the browser entry point of packages/preflight-engine. The workspace consumes ingest, scan, applyFix, verifyAnswer and getDemoWorkspace. For an integration build use `REQUIRE_ENGINE=1 npm run build`. The frontend-only build can exercise onboarding and recovery while the engine is being developed.

Run `npm test` for the original sample model. After building, run `npx playwright install chromium && npm run test:browser` for desktop and mobile checks. The unfamiliar-document test requires the engine package and checks a real correction, a sourced answer and a report download.
