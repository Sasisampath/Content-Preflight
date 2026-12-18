// The complete local application: serves the built site and, when keys are present in
// .env.local, the model endpoints. Listens on this computer only. Keys never reach the browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { loadEnv } from './server/env.mjs';
import { ProviderError, geminiCompare, geminiRead, openaiDraft, openaiExplain, openaiOnline, openaiReview, openaiRewrite, openaiRoute, pickModels } from './server/providers.mjs';
import { unsupportedFigures, checkOnline, checkComparison, checkExplanation, checkReading, checkReview, checkRoute } from './server/validate.mjs';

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
async function gemini(call) {
  let last;
  const tried = [];
  for (const model of geminiOrder.slice(0, GEMINI_ATTEMPTS)) {
    try {
      const result = await call(model);
      geminiOrder = [model, ...geminiOrder.filter((id) => id !== model)];
      return { ...result, tried };
    } catch (error) {
      last = error;
      if (!(error instanceof ProviderError) || ![404, 429, 500, 503, 504].includes(error.status)) throw error;
      tried.push(model);
      // A model that just failed goes to the back, so the next request does not wait on it again.
      geminiOrder = [...geminiOrder.filter((id) => id !== model), model];
      console.log('          Gemini ' + model + ' unavailable (' + error.status + '), trying the next model');
    }
  }
  throw new ProviderError('Gemini', last.status, 'did not answer after trying ' + tried.length + ' models (last: ' + last.message.replace(/^Gemini: /, '') + '). Nothing was changed; you can retry.');
}
const meta = (provider, result) => ({ provider, model: result.model, ms: result.ms, ...(result.tried?.length ? { tried: result.tried } : {}) });

const api = {
  async read(input) {
    need('gemini');
    if (!/^(image\/(png|jpe?g|webp|heic|heif)|application\/pdf)$/.test(input.mimeType || '')) throw Object.assign(Error('Gemini reads PNG, JPEG, WebP, HEIC and PDF files.'), { status: 415 });
    const result = await gemini((model) => geminiRead({ key: keys.gemini, model, mimeType: input.mimeType, dataBase64: input.dataBase64 }));
    return { ...checkReading(result.raw), ...meta('Gemini', result) };
  },
  async compare(input) {
    need('gemini');
    const ok = (image) => /^image\/(png|jpe?g|webp)$/.test(image?.mimeType || '') && image.dataBase64;
    if (!ok(input.reference) || !ok(input.candidate)) throw Object.assign(Error('Both files must be PNG, JPEG or WebP images.'), { status: 415 });
    const result = await gemini((model) => geminiCompare({ key: keys.gemini, model, reference: input.reference, candidate: input.candidate }));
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
    // Open each cited page from here, so a link that does not exist is never shown as evidence.
    const opened = {};
    await Promise.all(result.sources.map(async (source) => {
      try { const page = await fetch(source.url, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; ContentPreflight-local/1.0)', accept: 'text/html,*/*' } }); opened[source.url] = page.status < 400 || page.status === 403 || page.status === 429; await page.body?.cancel(); }
      catch { opened[source.url] = false; }
    }));
    return { ...checkOnline(result, opened), searched: result.searched, ...meta('OpenAI', result) };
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
