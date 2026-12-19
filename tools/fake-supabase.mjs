// A stand-in for the parts of Supabase Auth (GoTrue) that Preflight uses, for tests that run without a Supabase project.
// It is NOT Supabase: it only lets the sign-in flow be exercised offline. Real-Supabase checks are run separately and reported separately.
// Mails are not sent; the links that would be emailed are listed at GET /_outbox.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
const port = Number(process.env.FAKE_SUPABASE_PORT) || 4192, ANON = 'test-anon-key';
const users = new Map(), tokens = new Map(), links = new Map(), outbox = [];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (user, ttl = 3600) => { const t = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + ttl })}.${createHash('sha256').update(randomUUID()).digest('base64url')}`; tokens.set(t, user.id); return t; };
const view = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.confirmed ? new Date().toISOString() : null, confirmed_at: u.confirmed ? new Date().toISOString() : null, app_metadata: { provider: 'email' }, user_metadata: {}, identities: [], created_at: new Date().toISOString() });
const session = (u) => ({ access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + randomUUID(), user: view(u) });
const refresh = new Map();
const json = (res, status, body, extra = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', ...extra }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const readBody = async (req) => { const c = []; for await (const x of req) c.push(x); try { return JSON.parse(Buffer.concat(c).toString() || '{}'); } catch { return {}; } };
const mail = (user, type, redirect) => { const token = randomUUID(); links.set(token, { id: user.id, type, redirect }); outbox.push({ to: user.email, type, link: `http://127.0.0.1:${port}/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(redirect || '')}` }); };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return json(res, 204);
  if (url.pathname === '/_outbox') return json(res, 200, outbox);
  if (url.pathname === '/_reset') { users.clear(); tokens.clear(); links.clear(); outbox.length = 0; return json(res, 200, {}); }
  if (url.pathname === '/_expire') { tokens.clear(); return json(res, 200, {}); }
  if (!url.pathname.endsWith('/verify') && url.searchParams.get('apikey') !== ANON && req.headers.apikey !== ANON) return json(res, 401, { message: 'No API key found in request' });
  const path = url.pathname.replace('/auth/v1', '');
  if (path === '/signup') {
    const { email, password } = await readBody(req), key = String(email || '').toLowerCase();
    if (!key || !password) return json(res, 422, { error_code: 'validation_failed', msg: 'Signup requires a valid password' });
    if (String(password).length < 8) return json(res, 422, { error_code: 'weak_password', msg: 'Password should be at least 8 characters.' });
    let user = users.get(key);
    if (!user) { user = { id: randomUUID(), email: key, password, confirmed: false }; users.set(key, user); mail(user, 'signup', url.searchParams.get('redirect_to')); }
    return json(res, 200, view(user)); // the same answer whether or not the address was already registered
  }
  if (path === '/resend') { const { email } = await readBody(req), user = users.get(String(email || '').toLowerCase()); if (user && !user.confirmed) mail(user, 'signup', url.searchParams.get('redirect_to')); return json(res, 200, {}); }
  if (path === '/verify') {
    const link = links.get(url.searchParams.get('token')); const to = url.searchParams.get('redirect_to') || 'http://127.0.0.1:4177/';
    if (!link) return res.writeHead(302, { Location: to + '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired' }).end();
    links.delete(url.searchParams.get('token')); const user = [...users.values()].find((u) => u.id === link.id); user.confirmed = true;
    const s = session(user); return res.writeHead(302, { Location: `${to}#access_token=${s.access_token}&expires_in=3600&expires_at=${s.expires_at}&refresh_token=${s.refresh_token}&token_type=bearer&type=${link.type}` }).end();
  }
  if (path === '/token') {
    const body = await readBody(req), grant = url.searchParams.get('grant_type');
    if (grant === 'refresh_token') { const id = refresh.get(body.refresh_token); const u = [...users.values()].find((x) => x.id === id); return u ? json(res, 200, session(u)) : json(res, 400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }); }
    const user = users.get(String(body.email || '').toLowerCase());
    if (!user || user.password !== body.password) return json(res, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    if (!user.confirmed) return json(res, 400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
    const s = session(user); refresh.set(s.refresh_token, user.id); return json(res, 200, s);
  }
  if (path === '/recover') { const { email } = await readBody(req), user = users.get(String(email || '').toLowerCase()); if (user) mail(user, 'recovery', url.searchParams.get('redirect_to')); return json(res, 200, {}); }
  if (path === '/user') {
    const id = tokens.get((req.headers.authorization || '').replace(/^Bearer /, '')), user = [...users.values()].find((u) => u.id === id);
    if (!user) return json(res, 401, { msg: 'invalid JWT', error_code: 'bad_jwt' });
    if (req.method === 'PUT') { const { password } = await readBody(req); if (String(password || '').length < 8) return json(res, 422, { error_code: 'weak_password', msg: 'Password should be at least 8 characters.' }); user.password = password; }
    return json(res, 200, view(user));
  }
  if (path === '/logout') return json(res, 204);
  return json(res, 404, { msg: 'not found: ' + path });
}).listen(port, '127.0.0.1', () => console.log('fake Supabase Auth on ' + port));
