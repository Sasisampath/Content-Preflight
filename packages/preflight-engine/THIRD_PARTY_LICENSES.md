# Third-party licences

Versions are those installed when this file was written (17 December 2026). Check `package-lock.json` for the exact versions in use.

## Shipped in the browser bundle (`dist/`)

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| [pdfjs-dist](https://github.com/mozilla/pdf.js) (PDF.js, Mozilla) | 6.5.438 | Apache-2.0 | Reading text from PDFs. Shipped as `preflight-pdf.js` and `pdf.worker.min.mjs`. |
| [htmlparser2](https://github.com/fb55/htmlparser2) | 12.0.0 | MIT | Reading HTML. |
| [entities](https://github.com/fb55/entities) | 9.0.0 / 8.1.0 | BSD-2-Clause | Decoding HTML entities. |
| [domhandler](https://github.com/fb55/domhandler) | 6.0.1 | BSD-2-Clause | Dependency of htmlparser2. |
| [domutils](https://github.com/fb55/domutils) | 4.1.2 | BSD-2-Clause | Dependency of htmlparser2. |
| [domelementtype](https://github.com/fb55/domelementtype) | 3.0.0 | BSD-2-Clause | Dependency of htmlparser2. |
| [dom-serializer](https://github.com/cheeriojs/dom-serializer) | 3.2.0 | MIT | Dependency of domutils. |

Apache-2.0 requires that the licence text and any NOTICE file travel with redistributed copies. If `dist/` is published with the website, keep the licence header comments in `preflight-pdf.js` and `pdf.worker.min.mjs`, and link to this file.

`pdfjs-dist` lists `@napi-rs/canvas` (MIT) as an optional dependency for Node. It is not part of the browser bundle.

## Development only (not shipped)

| Package | Licence | Used for |
| --- | --- | --- |
| [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 | MIT | Generating the sample PDFs in `demo-workspace/files`. |
| [Vite](https://github.com/vitejs/vite) 8 | MIT | Building the bundle; playground dev server. |
| [Vitest](https://github.com/vitest-dev/vitest) 5 | MIT | Tests and accuracy measurement. |
| [TypeScript](https://github.com/microsoft/TypeScript) 7 | Apache-2.0 | Type checking and `.d.ts` files. |

## Considered, not used

- **Transformers.js** (Apache-2.0): not integrated. See "What was not built" in the README.
- **promptfoo** (MIT): not used. There are no prompts or model outputs to evaluate.

## Sample content

Everything in `demo-workspace/` is fictional and was written for this project. "Halcyon Systems", "Tessera Relay", "Tessera Vault" and "Tessera Connect" are invented names; any resemblance to real companies or products is unintended. The fonts in the sample PDFs are the standard PDF fonts (Helvetica) and are not embedded.
