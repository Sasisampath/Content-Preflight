// Serves public-build/ on this computer only. No dependencies, no network access needed.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
const root = resolve('public-build'), port = Number(process.env.PORT) || 4177;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.pdf': 'application/pdf' };
createServer(async (request, response) => {
  try {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) throw Object.assign(Error('Forbidden'), { status: 403 });
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(body);
  } catch (error) {
    response.writeHead(error.status || 404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(error.status === 403 ? 'Forbidden' : 'Not found');
  }
}).listen(port, '127.0.0.1', () => console.log('Content Preflight is running at http://127.0.0.1:' + port + '  (Ctrl+C to stop)'));
