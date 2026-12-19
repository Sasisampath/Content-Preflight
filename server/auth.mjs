// Sign-in for the model endpoints. Accounts live in Supabase Auth; the browser signs in with
// supabase-js and sends its access token as "Authorization: Bearer ...". This module asks Supabase
// who the token belongs to (GET /auth/v1/user), so a forged or expired token is refused, and it
// limits how often one account (or one address, when there is no account) may call the endpoints.
//
//   * SUPABASE_URL and SUPABASE_ANON_KEY set  -> sign-in is required.
//   * Not set, run on this computer (npm start) -> open, as before: your own keys, your own machine.
//   * Not set, run on Vercel                   -> the model endpoints refuse every request (fails closed).
import { createHash } from 'node:crypto';

const url = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const anon = () => process.env.SUPABASE_ANON_KEY || '';
export const hosted = () => Boolean(process.env.VERCEL);
// PREFLIGHT_NO_AUTH=1 turns sign-in off for local test runs; it is ignored on Vercel.
const off = () => process.env.PREFLIGHT_NO_AUTH === '1' && !hosted();
export const authRequired = () => !off() && (Boolean(url() && anon()) || hosted());
// The anon key is public by design (it only identifies the project); row-level rules protect data.
export const publicAuth = () => (off() ? { required: false, url: '', anonKey: '' } : url() && anon() ? { required: true, url: url(), anonKey: anon() } : { required: hosted(), url: '', anonKey: '', problem: hosted() ? 'Sign-in is not configured on this deployment.' : null });

const cache = new Map(); // sha256(token) -> { id, until }
const TTL = 60_000;
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function requireUser(request) {
  if (!authRequired()) return { id: 'local', email: null };
  if (!(url() && anon())) throw fail(503, 'Sign-in is not configured on this deployment.');
  const header = request.headers.authorization || '';
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (!token || token.length > 4096) throw fail(401, 'Please sign in to use Preflight.');
  const key = createHash('sha256').update(token).digest('hex');
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.user;
  let reply;
  try { reply = await fetch(url() + '/auth/v1/user', { headers: { apikey: anon(), Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) }); }
  catch { throw fail(503, 'Sign-in could not be checked right now. Try again in a moment.'); }
  if (reply.status === 401 || reply.status === 403) throw fail(401, 'Your session has ended. Please sign in again.');
  if (!reply.ok) throw fail(503, 'Sign-in could not be checked right now. Try again in a moment.');
  const data = await reply.json().catch(() => ({}));
  if (!data.id || !(data.email_confirmed_at || data.confirmed_at)) throw fail(401, 'Confirm your email address to use Preflight.');
  const user = { id: data.id, email: data.email ?? null };
  if (cache.size > 500) for (const [k, v] of cache) if (v.until < Date.now()) cache.delete(k);
  cache.set(key, { user, until: Date.now() + TTL });
  return user;
}

// A sliding window per key, kept in memory. On Vercel each warm instance keeps its own counts, so
// this slows abuse down but is not a global quota; a shared store would be needed for that.
const windows = new Map();
export function limit(key, { max, per }) {
  const now = Date.now(), list = (windows.get(key) || []).filter((t) => now - t < per);
  if (list.length >= max) { windows.set(key, list); throw Object.assign(fail(429, 'Too many requests. Please wait a moment and try again.'), { retryAfter: Math.ceil((per - (now - list[0])) / 1000) }); }
  list.push(now); windows.set(key, list);
  if (windows.size > 2000) for (const [k, v] of windows) if (!v.length || now - v[v.length - 1] > 3_600_000) windows.delete(k);
}
export const clientAddress = (request) => (hosted() ? (request.headers['x-forwarded-for'] || '').split(',')[0].trim() || request.headers['x-real-ip'] : '') || request.socket?.remoteAddress || 'unknown';
export const LIMITS = { user: { max: 60, per: 60_000 }, userHour: { max: 400, per: 3_600_000 }, stranger: { max: 20, per: 60_000 } };
