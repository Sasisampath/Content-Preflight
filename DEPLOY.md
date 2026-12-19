# Deploying preflight. (Vercel + Supabase)

One Vercel project serves everything: the static site from `public-build/` and the model endpoints as one function, `api/[...path].mjs`, which runs the same code as `npm start` (`server/app.mjs`). Provider keys are read only by that function.

## One-time setup
1. **Supabase** (free): create a project. Authentication → Providers → Email: enabled, *Confirm email* on. Authentication → URL Configuration: Site URL = your production URL; Redirect URLs = `https://<your-domain>/**` and `http://127.0.0.1:4177/**`. Optionally add SMTP (the built-in sender is limited to a few emails an hour).
2. **Vercel** → the project → Settings → Environment Variables (Production, and Preview if you test previews): `GEMINI_API_KEY`, `OPENAI_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Optional: `GEMINI_MODEL`, `OPENAI_MODEL`.
3. **Vercel** → Settings → Deployment Protection → Vercel Authentication: *Disabled* for production, so visitors need no Vercel account.
4. Push the branch Vercel builds from. `vercel.json` carries the build, the function (60 s, 1 GB) and the page rewrites (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback`, `/app`).

## How it is protected
- The model endpoints need `Authorization: Bearer <Supabase access token>`; the function asks Supabase who the token belongs to and requires a confirmed email. Without Supabase configured, a Vercel deployment refuses every model request (it never runs open). Only `npm start` on your own computer runs without accounts.
- Per account: 60 requests a minute, 400 an hour. Per address with bad tokens: 20 a minute. Counts live in each warm function instance, so this slows abuse; it is not a global quota.
- Requests must come from the site itself (origin and fetch-site checks). Keys never reach the browser. The anon key sent to the browser is public by design.
- Browser data (brand profiles, onboarding, sidebar state) is stored under a key that includes the account id.

## Hosted limits
- A Vercel function accepts about 4.5 MB per request. The app reduces larger images in the browser before upload, and says so if it cannot. PDFs and slide decks are read in the browser and only their text is sent.
- Functions have no persistent disk; nothing is stored on the server.
- A 60 s ceiling applies per request, so on Vercel Gemini gets two model attempts before the labelled OpenAI fallback.

## Local
`npm start` is unchanged: leave `SUPABASE_URL` empty for no sign-in, or set both to try sign-in locally (add `http://127.0.0.1:4177/**` to Supabase's redirect URLs).
