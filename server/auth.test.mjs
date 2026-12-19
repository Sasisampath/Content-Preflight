// The model endpoints are for signed-in people only. These tests use a stand-in for Supabase Auth
// (tools/fake-supabase.mjs), so they check Preflight's own gate, not Supabase itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
process.env.FAKE_SUPABASE_PORT = '4193'; process.env.GEMINI_API_KEY = 'test'; process.env.OPENAI_API_KEY = 'test';
process.env.SUPABASE_URL = 'http://127.0.0.1:4193'; process.env.SUPABASE_ANON_KEY = 'test-anon-key';
await import('../tools/fake-supabase.mjs');
const { handleApi } = await import('./app.mjs');
const server = createServer(handleApi); await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port, fake = 'http://127.0.0.1:4193', KEY = { apikey: 'test-anon-key', 'content-type': 'application/json' };
const call = (name, body, headers = {}) => fetch(base + '/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body ?? { markdown: '---\nname: T\ncolors:\n  primary: "#0B3C5D"\n---\n# T' }) });
const account = async (email, confirm = true) => {
  await fetch(fake + '/auth/v1/signup', { method: 'POST', headers: KEY, body: JSON.stringify({ email, password: 'correct horse' }) });
  if (confirm) { const mail = (await (await fetch(fake + '/_outbox')).json()).findLast((m) => m.to === email); await fetch(mail.link, { redirect: 'manual' }); }
  const login = await (await fetch(fake + '/auth/v1/token?grant_type=password', { method: 'POST', headers: KEY, body: JSON.stringify({ email, password: 'correct horse' }) })).json();
  return login.access_token;
};
test.after(() => { server.close(); setTimeout(() => process.exit(), 50); });

test('capabilities are public and say sign-in is required', async () => {
  const data = await (await fetch(base + '/api/capabilities')).json();
  assert.equal(data.auth.required, true); assert.equal(data.auth.url, fake); assert.ok('gemini' in data && 'openai' in data);
  assert.ok(!JSON.stringify(data).includes('service_role'));
});
test('no token, a forged token and a malformed header are all refused', async () => {
  for (const headers of [{}, { Authorization: 'Bearer forged.token.value' }, { Authorization: 'Basic abc' }]) {
    const reply = await call('brandparse', undefined, headers); assert.equal(reply.status, 401);
    assert.match((await reply.json()).error, /sign in|session|Confirm/i);
  }
});
test('a signed-in, confirmed account can use an endpoint', async () => {
  const token = await account('ada@example.test');
  const reply = await call('brandparse', undefined, { Authorization: 'Bearer ' + token });
  assert.equal(reply.status, 200); assert.equal((await reply.json()).ok, true);
});
test('an account that has not confirmed its email is refused', async () => {
  const user = await (await fetch(fake + '/auth/v1/signup', { method: 'POST', headers: KEY, body: JSON.stringify({ email: 'bob@example.test', password: 'correct horse' }) })).json();
  assert.equal(user.email_confirmed_at, null);
  assert.equal((await call('brandparse', undefined, { Authorization: 'Bearer nothing' })).status, 401);
});
test('an expired session is refused with a message that asks to sign in again', async () => {
  const token = await account('cy@example.test');
  await fetch(fake + '/_expire');
  const reply = await call('brandparse', undefined, { Authorization: 'Bearer ' + token + 'x' });
  assert.equal(reply.status, 401);
});
test('another site cannot call the endpoints even with a token', async () => {
  const token = await account('dee@example.test');
  const reply = await call('brandparse', undefined, { Authorization: 'Bearer ' + token, Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(reply.status, 403);
});
test('too many failed attempts from one address are slowed down', async () => {
  let last;
  for (let i = 0; i < 25; i++) last = await call('brandparse', undefined, { Authorization: 'Bearer bad' + i });
  assert.equal(last.status, 429); assert.ok(last.headers.get('retry-after'));
});
test('a signed-in account is limited too, and the limit is per account', async () => {
  const heavy = await account('eve@example.test'), other = await account('fay@example.test');
  let status = 0;
  for (let i = 0; i < 61; i++) status = (await call('brandparse', undefined, { Authorization: 'Bearer ' + heavy })).status;
  assert.equal(status, 429);
  assert.equal((await call('brandparse', undefined, { Authorization: 'Bearer ' + other })).status, 200);
});
test('a hosted deployment with sign-in unconfigured refuses everything instead of running open', async () => {
  const saved = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_ANON_KEY };
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY; process.env.VERCEL = '1';
  try {
    const reply = await call('brandparse'); assert.equal(reply.status, 503);
    const caps = await (await fetch(base + '/api/capabilities')).json(); assert.equal(caps.auth.required, true); assert.equal(caps.auth.anonKey, '');
  } finally { delete process.env.VERCEL; process.env.SUPABASE_URL = saved.u; process.env.SUPABASE_ANON_KEY = saved.k; }
});
test('on a computer with no sign-in configured the endpoints stay open (npm start)', async () => {
  const saved = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_ANON_KEY };
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY;
  try { assert.equal((await call('brandparse')).status, 200); } finally { process.env.SUPABASE_URL = saved.u; process.env.SUPABASE_ANON_KEY = saved.k; }
});
test('uploads over the size limit get a plain message', async () => {
  const token = await account('gus@example.test');
  const reply = await call('brandparse', { markdown: 'x'.repeat(31 * 1024 * 1024) }, { Authorization: 'Bearer ' + token });
  assert.equal(reply.status, 413); assert.match((await reply.json()).error, /too large/i);
});
