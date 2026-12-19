// The complete local application: serves the built site and, when keys are present in
// .env.local, the model endpoints. Listens on this computer only. Keys never reach the browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { loadEnv } from './server/env.mjs';
import { ProviderError, geminiCompare, geminiRead, openaiCompare, openaiDraft, openaiExplain, openaiOnline, openaiRead, openaiReview, openaiRewrite, openaiRoute, pickModels } from './server/providers.mjs';
import { parseDesignMd, normalizeImage, measureColors, geminiBrandInspect, openaiBrandInspect, checkBrandInspect, openaiBrandExtract, checkBrandExtract, openaiBrandLanguage, checkBrandLanguage } from './server/brand.mjs';
import { unsupportedFigures, checkOnline, pageText, checkComparison, checkExplanation, checkReading, checkReview, checkRoute } from './server/validate.mjs';

const keys = loadEnv();
const root = resolve('public-build'), port = Number(process.env.PORT) || 4177;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8', '.pdf': 'application/pdf' };
const models = await pickModels(keys);
const capabilities = () => ({
  gemini: { available: Boolean(keys.gemini && models.gemini), model: models.gemini, role: 'Reads images and scans; compares a visual with its approved reference', problem: keys.gemini ? models.errors.gemini ?? null : 'GEMINI_API_KEY is not set in .env.local' },
  openai: { available: Boolean(keys.openai && models.openai), model: models.openai, role: 'Judges whether wording changes the meaning of the approved source', problem: keys.openai ? models.errors.openai ?? null : 'OPENAI_API_KEY is not set in .env.local' },
});
const send = (response, status, body) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(body)); };
async function body(request, limit = 30 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > limit) throw Object.assign(Error('The file is too large (30 MB limit).'), { status: 413 }); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
const need = (provider) => { if (!capabilities()[provider].available) throw Object.assign(Error(capabilities()[provider].problem || provider + ' is not configured'), { status: 503 }); };
// Gemini models are sometimes busy, slow or out of quota for a while. Work down the list of
// models this key offers, and start next time from the one that answered.
let geminiOrder = [models.gemini, ...(models.geminiFallbacks ?? [])].filter(Boolean);
const GEMINI_ATTEMPTS = 4; // with per-request timeouts this bounds a read at about 100 s and a comparison at about 140 s
const OUTAGE = process.env.PREFLIGHT_SIMULATE_GEMINI_OUTAGE === '1'; // for rehearsing and testing the fallback
async function gemini(call, fallback) {
  let last = new ProviderError('Gemini', 503, 'outage simulated for a rehearsal');
  const tried = [];
  for (const model of OUTAGE ? [] : geminiOrder.slice(0, GEMINI_ATTEMPTS)) {
    try {
      const result = await call(model);
      geminiOrder = [model, ...geminiOrder.filter((id) => id !== model)];
      return { ...result, provider: 'Gemini', tried };
    } catch (error) {
      last = error;
      if (!(error instanceof ProviderError) || ![404, 429, 500, 503, 504].includes(error.status)) throw error;
      tried.push(model);
      // A model that just failed goes to the back, so the next request does not wait on it again.
      geminiOrder = [...geminiOrder.filter((id) => id !== model), model];
      console.log('          Gemini ' + model + ' unavailable (' + error.status + '), trying the next model');
    }
  }
  const why = last.message.replace(/^Gemini: /, '');
  // Gemini is down. If OpenAI is configured it does the same job, and the answer says so everywhere it is shown.
  if (fallback && keys.openai && models.openai) {
    try {
      console.log('          Gemini did not answer; using OpenAI as a labelled fallback');
      return { ...(await fallback()), provider: 'OpenAI', fallbackFor: 'Gemini', fallbackReason: why, tried };
    } catch (error) { throw new ProviderError('Gemini', last.status, 'did not answer (' + why + '), and the OpenAI fallback also failed (' + error.message.replace(/^OpenAI: /, '') + '). Nothing was changed; you can retry.'); }
  }
  throw new ProviderError('Gemini', last.status, 'did not answer after trying ' + tried.length + ' models (last: ' + why + '). Nothing was changed; you can retry.');
}
const meta = (provider, result) => ({ provider: result.provider ?? provider, model: result.model, ms: result.ms, ...(result.tried?.length ? { tried: result.tried } : {}), ...(result.fallbackFor ? { fallbackFor: result.fallbackFor, fallbackReason: result.fallbackReason } : {}) });

const api = {
  async read(input) {
    need('gemini');
    if (!/^(image\/(png|jpe?g|webp|heic|heif)|application\/pdf)$/.test(input.mimeType || '')) throw Object.assign(Error('Gemini reads PNG, JPEG, WebP, HEIC and PDF files.'), { status: 415 });
    const result = await gemini((model) => geminiRead({ key: keys.gemini, model, mimeType: input.mimeType, dataBase64: input.dataBase64 }), /^image\//.test(input.mimeType) ? () => openaiRead({ key: keys.openai, model: models.openai, mimeType: input.mimeType, dataBase64: input.dataBase64 }) : null);
    return { ...checkReading(result.raw), ...meta('Gemini', result) };
  },
  async compare(input) {
    need('gemini');
    const ok = (image) => /^image\/(png|jpe?g|webp)$/.test(image?.mimeType || '') && image.dataBase64;
    if (!ok(input.reference) || !ok(input.candidate)) throw Object.assign(Error('Both files must be PNG, JPEG or WebP images.'), { status: 415 });
    const result = await gemini((model) => geminiCompare({ key: keys.gemini, model, reference: input.reference, candidate: input.candidate }), () => openaiCompare({ key: keys.openai, model: models.openai, reference: input.reference, candidate: input.candidate }));
    return { ...checkComparison(result.raw), ...meta('Gemini', result) };
  },
  async review(input) {
    need('openai');
    const statements = (input.statements || []).slice(0, 60), passages = (input.passages || []).slice(0, 150);
    if (!statements.length || !passages.length) return { kept: [], discarded: [], reviewed: 0, provider: 'OpenAI', model: models.openai, ms: 0 };
    const result = await openaiReview({ key: keys.openai, model: models.openai, statements, passages });
    return { ...checkReview(result.raw, statements, passages), reviewed: statements.length, ...meta('OpenAI', result) };
  },
  async rewrite(input) {
    need('openai');
    const statement = String(input.statement || '').slice(0, 600), passage = String(input.passage || '').slice(0, 600);
    const result = await openaiRewrite({ key: keys.openai, model: models.openai, statement, passage });
    const rewrite = String(result.raw.rewrite || '').replace(/\s+/g, ' ').trim();
    const stray = unsupportedFigures(rewrite, [statement, passage]);
    return { rewrite: stray.length || !rewrite ? null : rewrite, problem: !rewrite ? 'empty rewrite' : stray.length ? 'used a figure that is in neither text: ' + stray.join(', ') : null, ...meta('OpenAI', result) };
  },
  async online(input) {
    need('openai');
    const claim = String(input.claim || '').replace(/["\n\r]/g, ' ').slice(0, 500);
    if (claim.split(' ').length < 3) throw Object.assign(Error('The claim is too short to search for.'), { status: 400 });
    const result = await openaiOnline({ key: keys.openai, model: models.openai, claim });
    // Fetch each cited page from here. A link that does not open is dropped; a page whose text does not
    // contain the quoted words stays a research lead and is never called evidence.
    const pages = {};
    await Promise.all(result.sources.map(async (source) => {
      try {
        const page = await fetch(source.url, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; ContentPreflight-local/1.0)', accept: 'text/html,text/plain,*/*' } });
        if (page.status >= 400) { pages[source.url] = page.status === 403 || page.status === 429; await page.body?.cancel(); return; }
        const type = page.headers.get('content-type') || '';
        pages[source.url] = /text\/|html|xml/.test(type) ? pageText((await page.text()).slice(0, 2_000_000)) : true;
      } catch { pages[source.url] = false; }
    }));
    return { ...checkOnline(result, pages), searched: result.searched, ...meta('OpenAI', result) };
  },
  async explain(input) {
    need('openai');
    const result = await openaiExplain({ key: keys.openai, model: models.openai, finding: input.finding });
    return { ...checkExplanation(result.raw, input.finding), ...meta('OpenAI', result) };
  },
  async route(input) {
    need('openai');
    const result = await openaiRoute({ key: keys.openai, model: models.openai, question: String(input.question || '').slice(0, 500), facts: input.facts || [] });
    return { route: checkRoute(result.raw, input.facts || []), ...meta('OpenAI', result) };
  },
  async draft(input) {
    need('openai');
    const result = await openaiDraft({ key: keys.openai, model: models.openai, question: String(input.question || '').slice(0, 500), verification: input.verification });
    return { answer: String(result.raw.answer || ''), ...meta('OpenAI', result) };
  },
  // Brand guidelines. Parsing and colour measurement need no key; the rest use the same two providers.
  async brandparse(input) { return { ...parseDesignMd(input.markdown), provider: 'DESIGN.md parser', model: '@google/design.md', ms: 0 }; },
  async brandcolors(input) {
    const started = Date.now();
    const result = await measureColors(input.image, input.palette, Number(input.tolerance) > 0 ? Number(input.tolerance) : 10);
    return { ...result, provider: 'sharp', model: 'pixel measurement', ms: Date.now() - started };
  },
  async brandextract(input) {
    need('openai');
    const source = String(input.text || '');
    if (source.trim().length < 20) throw Object.assign(new Error('There is no text to read rules from.'), { status: 400 });
    const result = await openaiBrandExtract({ key: keys.openai, model: models.openai, text: source });
    return { ...checkBrandExtract(result.raw, source), ...meta('OpenAI', result) };
  },
  async brandinspect(input) {
    need('gemini');
    const logos = (input.logos || []).slice(0, 3), rules = String(input.rules || '').slice(0, 4000);
    if (!logos.length) throw Object.assign(new Error('Approve at least one logo before comparing logos.'), { status: 400 });
    const [candidate, ...approved] = await Promise.all([input.candidate, ...logos].map((image) => normalizeImage(image, 1400)));
    const result = await gemini((model) => geminiBrandInspect({ key: keys.gemini, model, logos: approved, candidate, rules }), () => openaiBrandInspect({ key: keys.openai, model: models.openai, logos: approved, candidate, rules }));
    return { ...checkBrandInspect(result.raw, { logoCount: approved.length, rules }), ...meta('Gemini', result) };
  },
  async brandlanguage(input) {
    need('openai');
    const passages = (input.passages || []).slice(0, 80).map((p) => ({ id: String(p.id), document: String(p.document || '').slice(0, 80), place: String(p.place || '').slice(0, 40), text: String(p.text || '').slice(0, 500) }));
    const profile = input.profile || {};
    if (!passages.length) return { kept: [], dropped: [], reviewed: 0, provider: 'OpenAI', model: models.openai, ms: 0 };
    const result = await openaiBrandLanguage({ key: keys.openai, model: models.openai, profile, passages });
    return { ...checkBrandLanguage(result.raw, passages, profile), reviewed: passages.length, ...meta('OpenAI', result) };
  },
};

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  try {
    if (url.pathname === '/api/capabilities') return send(response, 200, capabilities());
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5);
      if (request.method !== 'POST' || !Object.hasOwn(api, name)) throw Object.assign(Error('Not found'), { status: 404 });
      // Only this application's own pages may use the model endpoints.
      const origin = request.headers.origin, site = request.headers['sec-fetch-site'];
      if ((origin && new URL(origin).host !== request.headers.host) || (site && site !== 'same-origin')) throw Object.assign(Error('Forbidden'), { status: 403 });
      const started = Date.now();
      const result = await api[name](await body(request));
      console.log(`${new Date().toISOString().slice(11, 19)}  /api/${name}  ${result.provider} ${result.model}  ${result.ms} ms (${Date.now() - started} ms in all)`);
      return send(response, 200, result);
    }
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) throw Object.assign(Error('Forbidden'), { status: 403 });
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(data);
  } catch (error) {
    if (url.pathname.startsWith('/api/')) {
      const status = error instanceof ProviderError ? 502 : error.status || (error instanceof SyntaxError ? 400 : 500);
      console.log(`${new Date().toISOString().slice(11, 19)}  ${url.pathname}  failed: ${error.message}`);
      return send(response, status, { error: error.message, provider: error.provider ?? null, providerStatus: error instanceof ProviderError ? error.status : null });
    }
    response.writeHead(error.status || 404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(error.status === 403 ? 'Forbidden' : 'Not found');
  }
}).listen(port, '127.0.0.1', () => {
  const c = capabilities();
  console.log('Content Preflight is running at http://127.0.0.1:' + port + '  (Ctrl+C to stop)');
  console.log('  Engine   deterministic rules, in the browser');
  for (const [name, entry] of Object.entries(c)) console.log('  ' + (name === 'gemini' ? 'Gemini  ' : 'OpenAI  ') + ' ' + (entry.available ? entry.model + ' · ' + entry.role.toLowerCase() : 'off · ' + entry.problem));
});
