# Third-party notices

Everything below is hosted locally in this repository or copied by `node build.mjs`. Nothing is loaded from a CDN.

| Component | What is used | Licence | Where |
| --- | --- | --- | --- |
| Page Mascot by Kamran Ahmed, https://github.com/nilbuild/page-mascot | The `cube` character's two sprite sheets, unmodified. The runtime in `dist/js/pip/pip-sprite.js` is a vanilla JavaScript port of the project's React component | MIT, Copyright (c) 2026 Kamran Ahmed | `dist/brand/pip/`, licence in `dist/brand/pip/LICENSE` |
| Preline UI 5.1.0, https://github.com/htmlstreamofficial/preline | The Stepper plugin only (`stepper-non-auto.mjs`), driving the introduction. No Preline CSS and no Tailwind build are used; the sidebar follows Preline's application-sidebar layout pattern but its markup, styles and toggle are written for this project | MIT for the JavaScript plugins (the package is dual "MIT and Preline UI Fair Use License"; the Fair Use licence covers Preline's templates and examples, none of which are copied here) | `public-build/vendor/preline/`, licence copied to `vendor/preline/LICENSE` |
| Fraunces variable font, via `@fontsource-variable/fraunces` | Headings | SIL Open Font License 1.1 | `public-build/vendor/fonts/`, licence in `vendor/fonts/LICENSE-fraunces` |
| Lumen template by Vantle | The landing page structure and scene | MIT | `dist/`, licence in `dist/LICENSE` |
| three.js | The landing page scene and the earlier 3D Pip kept for rollback | MIT | bundled in `dist/js/` |
| Geist and Geist Mono | Body and code text | SIL Open Font License 1.1 | copied to `public-build/vendor/fonts/` by the build |
| GSAP, Lenis, fflate | Landing page motion and scrolling; reading `.pptx` archives | GSAP standard licence; MIT; MIT | copied to `public-build/vendor/` by the build |
| pdf.js | Reading PDF text and page previews in the browser | Apache 2.0 | copied to `public-build/vendor/` by the build |
| `@google/design.md` 0.5.0, https://github.com/google-labs-code/design.md | Reads and validates imported DESIGN.md files (the `lint` API), on the local server only | Apache 2.0 | `node_modules`, licence in `vendor-licenses/LICENSE-google-design-md` |
| `colorjs.io` 0.7.1 | Colour difference (CIEDE2000) and OKLCH chroma for the brand colour check | MIT | `node_modules`, licence in `vendor-licenses/LICENSE-colorjs` |
| `sharp` 0.35.6 (with libvips) | Reading uploaded images and measuring their colours, on the local server only | Apache 2.0; the bundled libvips binaries are LGPL-3.0-or-later | `node_modules`, licence in `vendor-licenses/LICENSE-sharp` |
| Onda website template by 8B, https://github.com/8bsite/design-studio-website-template | The landing page layout and scroll-motion kit (CSS scroll-driven animations, inline motion script) | MIT, copyright 8B | `dist/index.html`, licence in `dist/landing/LICENSE-onda` |
| `@supabase/supabase-js` 2.120.1, https://github.com/supabase/supabase-js | Sign-up, login, sessions and password reset in the browser (UMD build served from this site) | MIT | `public-build/vendor/supabase/`, licence copied to `vendor/supabase/LICENSE` |

Not used: Driver.js and Tabler. Both were considered; neither was needed.

Brand guidelines: Design Pact (MIT), BrandMD (MIT) and Vale (MIT) were evaluated and are **not** integrated. Importing a brand from a website (BrandMD) would need a safe-public-URL fetcher that blocks private networks, and Design Pact and Vale add rule engines this feature does not yet need. They are listed as remaining work in the README.

The preflight. logo and icon in `dist/brand/` are the project's own approved artwork. `dist/brand/source/` holds the files as supplied; the others are resized or cropped copies made by `tools/make-brand-assets.cjs`, with the white background of the logo made transparent.
