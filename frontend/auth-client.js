// Sign-in for the browser, on Supabase Auth (supabase-js, MIT). Resolves `ready` once it is known whether
// this deployment needs an account and whether the visitor has one. With no sign-in configured (npm start on
// your own computer, or the static build) nothing changes and `auth.required` is false.
const LIB = "/vendor/supabase/supabase.js";
export const auth = { required: false, client: null, session: null, user: null, problem: null };

function load(src) {
  return new Promise((resolve, reject) => {
    if (window.supabase) return resolve();
    const tag = Object.assign(document.createElement("script"), { src, async: true });
    tag.onload = resolve; tag.onerror = () => reject(Error("The sign-in library did not load."));
    document.head.append(tag);
  });
}
async function start() {
  let config = null;
  try {
    const reply = await fetch("/api/capabilities", { cache: "no-store" });
    if (reply.ok && (reply.headers.get("content-type") || "").includes("json")) config = (await reply.json()).auth ?? null;
  } catch { /* no server: the static build */ }
  if (!config?.required) return auth;
  auth.required = true;
  if (!config.url || !config.anonKey) { auth.problem = config.problem || "Sign-in is not configured on this deployment."; return auth; }
  try {
    await load(LIB);
    auth.client = window.supabase.createClient(config.url, config.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit", storageKey: "preflight.auth" } });
    const { data } = await auth.client.auth.getSession();
    auth.session = data.session; auth.user = data.session?.user ?? null;
    auth.client.auth.onAuthStateChange((event, session) => { auth.session = session; auth.user = session?.user ?? null; if (event === "SIGNED_OUT" && !location.pathname.match(/^\/(login|signup|forgot-password|reset-password|auth)/) && /^\/app/.test(location.pathname)) location.replace("/login"); });
  } catch (error) { auth.problem = error.message; }
  return auth;
}
export const ready = start();

// The access token to send with a model request. getSession() refreshes an expired token first.
export async function authHeaders() {
  if (!auth.client) return {};
  const { data } = await auth.client.auth.getSession();
  return data.session ? { Authorization: "Bearer " + data.session.access_token } : {};
}
export async function signOut() { try { await auth.client?.auth.signOut(); } finally { location.assign("/"); } }
export function toLogin(reason = "") { const next = encodeURIComponent(location.pathname + location.search); location.replace("/login?next=" + next + (reason ? "&notice=" + reason : "")); }

// Everything kept in this browser is kept per account, so a second account on the same computer sees none of it.
const who = () => (auth.user?.id ? "." + auth.user.id : "");
export const scopeKey = (key) => key + who();
export const scopedStorage = {
  getItem: (key) => localStorage.getItem(scopeKey(key)),
  setItem: (key, value) => localStorage.setItem(scopeKey(key), value),
  removeItem: (key) => localStorage.removeItem(scopeKey(key)),
};
