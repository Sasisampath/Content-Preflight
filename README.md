# Content Preflight
An interactive, browser-only concept prototype for the Content, Reimagined! Trust challenge. It adapts the MIT-licensed Lumen landing page template by Vantle (https://github.com/MiddleSugar7000/lumen-saas-landing-page-template). Original CSS and procedural Three.js scene are retained and adapted; see LICENSE.
 
## Scope
The sample workspace scans three fictional Partner Summit snippets for explicit HH:MM AM/PM values. It flags conflicts and ambiguous/missing evidence, previews changes, lets a reviewer approve or manually edit source snippets, and verifies consistency using a deterministic rule-based check. No live AI model, external crawler, PDF parser, authentication, persistence, or external publishing is implemented.

## Run
Serve dist/ using a static HTTP server. Lumen's original dependency versions are loaded from jsDelivr (Three.js, GSAP, ScrollTrigger, SplitText, Lenis). The core sample workspace works without those CDN scripts. Fonts fall back to system sans-serif.

## Test
Run `node test-model.cjs` to execute the deterministic checking engine's assertions.
