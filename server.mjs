// The complete local application: serves the built site and the model endpoints. Listens on this computer only.
// Keys come from .env.local and never reach the browser. On Vercel the same endpoints run as a function (api/).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { handleApi, capabilities } from './server/app.mjs';
import { ROUTES } from './server/routes.mjs';

const root = resolve('public-build'), port = Number(process.env.PORT) || 4177;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8', '.pdf': 'application/pdf' };
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return handleApi(request, response);
  try {
    let path = decodeURIComponent(url.pathname).replace(/\/+$/, '') || '/';
    path = ROUTES[path] ?? (path === '/' ? '/index.html' : path);
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) throw Object.assign(Error('Forbidden'), { status: 403 });
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(data);
  } catch (error) {
    response.writeHead(error.status || 404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(error.status === 403 ? 'Forbidden' : 'Not found');
  }
}).listen(port, '127.0.0.1', () => {
  const c = capabilities();
  console.log('Content Preflight is running at http://127.0.0.1:' + port + '  (Ctrl+C to stop)');
  console.log('  Engine   deterministic rules, in the browser');
  for (const [name, entry] of Object.entries(c)) console.log('  ' + (name === 'gemini' ? 'Gemini  ' : 'OpenAI  ') + ' ' + (entry.available ? entry.model + ' · ' + entry.role.toLowerCase() : 'off · ' + entry.problem));
  console.log('  Sign-in  ' + (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY ? 'required (Supabase)' : 'off on this computer (SUPABASE_URL and SUPABASE_ANON_KEY are not set)'));
});
