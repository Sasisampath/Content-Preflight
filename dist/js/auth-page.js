// Sign up, confirm, log in, forgot and reset password. All of it is real Supabase Auth (supabase-js);
// nothing here keeps a password or pretends to sign anyone in.
import { auth, ready, signOut } from "./auth-client.js";
import { mountPip } from "./pip/pip-sprite.js";

const root = document.querySelector("#auth"), panel = document.querySelector("#panel"), host = document.querySelector("#pip-host");
const origin = location.origin, params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
// Only same-site paths are followed after signing in.
const next = (() => { const n = params.get("next") || ""; return /^\/(?!\/)[\w\-./?=&%]*$/.test(n) && !/^\/(login|signup|auth)/.test(n) ? n : "/app"; })();
let pip = null;
try { pip = mountPip(host, { state: "welcome", size: "100%" }); } catch { /* the page works without the mascot */ }
const feel = (state) => { try { pip?.setState(state); } catch { /* the mascot is decoration */ } };

const el = (tag, text = "", parent = panel, cls = "") => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; parent.append(n); return n; };
const view = (name, title, lead) => { panel.replaceChildren(); root.dataset.view = name; document.title = title + " · preflight."; el("h1", title); if (lead) el("p", lead, panel, "lead"); history.replaceState(null, "", { login: "/login", signup: "/signup", forgot: "/forgot-password", reset: "/reset-password" }[name] ? { login: "/login", signup: "/signup", forgot: "/forgot-password", reset: "/reset-password" }[name] + (name === "login" && next !== "/app" ? "?next=" + encodeURIComponent(next) : "") : location.pathname + location.search); };
const message = (parent, kind = "error") => { const m = el("p", "", parent, "msg " + kind); m.setAttribute("role", kind === "error" ? "alert" : "status"); return m; };
const field = (form, label, attrs) => {
  const wrap = el("label", "", form, "field"); el("span", label, wrap);
  const input = Object.assign(document.createElement("input"), attrs); wrap.append(input);
  input.addEventListener("focus", () => feel("curious")); input.addEventListener("blur", () => feel("idle"));
  return input;
};
const link = (text, go, parent, cls = "") => { const a = el("a", text, parent, cls); a.href = "#"; a.addEventListener("click", (e) => { e.preventDefault(); go(); }); return a; };
const busy = (button, on, label) => { button.disabled = on; button.textContent = on ? label : button.dataset.label; root.setAttribute("aria-busy", String(on)); };
const submit = (parent, label) => { const b = el("button", label, parent, "primary"); b.type = "submit"; b.dataset.label = label; return b; };
const friendly = (error) => {
  const m = (error?.message || "").toLowerCase();
  if (m.includes("invalid login")) return "That email and password do not match. Check them and try again.";
  if (m.includes("email not confirmed")) return "Confirm your email first: open the link we sent you.";
  if (m.includes("rate limit") || error?.status === 429) return "Too many attempts. Please wait a few minutes and try again.";
  if (m.includes("password") && m.includes("characters")) return "Choose a password with at least 8 characters.";
  if (m.includes("weak") || m.includes("pwned")) return "That password is too easy to guess. Choose a longer or less common one.";
  if (m.includes("network") || m.includes("failed to fetch")) return "Could not reach the sign-in service. Check your connection and try again.";
  return error?.message || "Something went wrong. Please try again.";
};
const arrived = (note) => { feel("celebrate"); view("done", note.title, note.lead); const m = message(panel, "ok"); m.textContent = "Opening your workspace…"; setTimeout(() => location.replace(next), 900); };

function login(prefill = "", notice = "") {
  view("login", "Welcome back", "Log in to pick up where you left off.");
  if (notice) message(panel, "info").textContent = notice;
  const form = el("form", "", panel); form.noValidate = false;
  const email = field(form, "Email", { type: "email", name: "email", autocomplete: "email", required: true, value: prefill, inputMode: "email" });
  const pass = field(form, "Password", { type: "password", name: "password", autocomplete: "current-password", required: true });
  const row = el("div", "", form, "row"); link("Forgot password?", () => forgot(email.value), row);
  const err = message(form), go = submit(form, "Log in");
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = ""; busy(go, true, "Logging in…"); feel("thinking");
    const { error } = await auth.client.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
    if (error) { busy(go, false); feel("error"); err.textContent = friendly(error); if (/confirm/i.test(error.message)) { const r = link("Send the confirmation email again", () => resend(email.value.trim(), err), form); } return; }
    arrived({ title: "You are in", lead: "Welcome back." });
  });
  const alt = el("p", "", panel, "alt"); alt.append("New to preflight.? "); link("Create an account", () => signup(email.value), alt);
}
function signup(prefill = "") {
  view("signup", "Create your account", "Start checking content against what is approved. Free while we are in preview.");
  const form = el("form", "", panel);
  const email = field(form, "Email", { type: "email", name: "email", autocomplete: "email", required: true, value: prefill, inputMode: "email" });
  const pass = field(form, "Password", { type: "password", name: "password", autocomplete: "new-password", required: true, minLength: 8 });
  el("small", "At least 8 characters.", form, "hint");
  const err = message(form), go = submit(form, "Create account");
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = ""; busy(go, true, "Creating account…"); feel("thinking");
    const { data, error } = await auth.client.auth.signUp({ email: email.value.trim(), password: pass.value, options: { emailRedirectTo: origin + "/auth/callback" } });
    if (error) { busy(go, false); feel("error"); err.textContent = friendly(error); return; }
    if (data.session) return arrived({ title: "Account created", lead: "You are signed in." });
    // Supabase answers the same way for an address that already has an account, so this page does too.
    check(email.value.trim());
  });
  const alt = el("p", "", panel, "alt"); alt.append("Already have an account? "); link("Log in", () => login(email.value), alt);
}
function check(address) {
  view("check", "Check your email", "We sent a confirmation link to " + address + ". Open it to finish creating your account. If it does not arrive in a few minutes, look in spam.");
  feel("awaiting");
  const m = message(panel, "info"), row = el("div", "", panel, "stack");
  const again = el("button", "Send the email again", row, "secondary"); again.type = "button";
  again.addEventListener("click", () => resend(address, m, again));
  link("Use a different email", () => signup(), row);
  link("Back to log in", () => login(address), row);
}
async function resend(address, out, button) {
  if (button) button.disabled = true;
  const { error } = await auth.client.auth.resend({ type: "signup", email: address, options: { emailRedirectTo: origin + "/auth/callback" } });
  out.className = "msg " + (error ? "error" : "ok"); out.textContent = error ? friendly(error) : "Sent. It can take a minute to arrive.";
  if (button) setTimeout(() => { button.disabled = false; }, 30000);
}
function forgot(prefill = "") {
  view("forgot", "Reset your password", "Enter your email and we will send you a link to choose a new password.");
  const form = el("form", "", panel);
  const email = field(form, "Email", { type: "email", name: "email", autocomplete: "email", required: true, value: prefill, inputMode: "email" });
  const err = message(form), go = submit(form, "Send reset link");
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = ""; busy(go, true, "Sending…"); feel("thinking");
    const { error } = await auth.client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: origin + "/reset-password" });
    busy(go, false);
    if (error && error.status !== 400) { feel("error"); err.textContent = friendly(error); return; }
    feel("awaiting"); form.replaceChildren(); el("p", "If an account exists for " + email.value.trim() + ", a reset link is on its way. It can take a minute.", form, "msg info");
  });
  const alt = el("p", "", panel, "alt"); link("Back to log in", () => login(email.value), alt);
}
function reset() {
  view("reset", "Choose a new password", "Pick something you have not used before.");
  const form = el("form", "", panel);
  const pass = field(form, "New password", { type: "password", name: "password", autocomplete: "new-password", required: true, minLength: 8 });
  const again = field(form, "Repeat the new password", { type: "password", name: "again", autocomplete: "new-password", required: true, minLength: 8 });
  const err = message(form), go = submit(form, "Save new password");
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    if (pass.value !== again.value) { err.textContent = "The two passwords are different."; feel("concerned"); return; }
    busy(go, true, "Saving…"); feel("thinking");
    const { error } = await auth.client.auth.updateUser({ password: pass.value });
    if (error) { busy(go, false); feel("error"); err.textContent = friendly(error); return; }
    arrived({ title: "Password updated", lead: "You are signed in with your new password." });
  });
}
function problem(title, text, back = true) {
  view("problem", title, text); feel("error");
  if (back) { const alt = el("p", "", panel, "alt"); link("Back to log in", () => login(), alt); }
}
async function callback() {
  view("confirming", "Confirming your email", "One moment…"); feel("thinking");
  const failure = hash.get("error_description") || params.get("error_description");
  if (failure) { const expired = /expired|invalid/i.test(failure); return problem(expired ? "That link has expired" : "We could not confirm your email", expired ? "Confirmation links work once and expire after a while. Log in or ask for a new one." : failure.replace(/\+/g, " ")); }
  const { data } = await auth.client.auth.getSession();
  if (data.session) return arrived({ title: "Email confirmed", lead: "Your account is ready." });
  // The link was opened in a different browser, or already used.
  problem("Email confirmed", "Your account is confirmed. Log in to continue.", false); login("", "Your email is confirmed. Log in to continue.");
}

(async function main() {
  await ready;
  const path = location.pathname.replace(/\/+$/, "");
  if (!auth.required) { view("local", "Sign-in is off here", "This copy of preflight. runs on your own computer without accounts."); const a = el("a", "Open the workspace", panel, "primary"); a.href = "/app"; return; }
  if (!auth.client) return problem("Sign-in is unavailable", auth.problem || "Sign-in could not start. Please try again later.", false);
  // Recovery links sign the visitor in just enough to choose a new password.
  let recovering = path === "/reset-password" && (hash.get("type") === "recovery" || params.has("code"));
  auth.client.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") { recovering = true; reset(); } });
  if (path === "/auth/callback") return callback();
  if (path === "/reset-password") {
    const { data } = await auth.client.auth.getSession();
    if (hash.get("error_description")) return problem("That link has expired", "Reset links work once and expire after a while. Request a new one.", false), forgot();
    if (data.session || recovering) return reset();
    return forgot();
  }
  const { data } = await auth.client.auth.getSession();
  if (data.session) { view("already", "You are already signed in", "Continue to your workspace, or sign out to use another account."); feel("positive"); const go = el("a", "Open the workspace", panel, "primary"); go.href = next; const out = el("button", "Log out", panel, "secondary"); out.type = "button"; out.addEventListener("click", signOut); return; }
  const notice = params.get("notice") === "expired" ? "Your session ended. Please log in again." : "";
  if (path === "/signup") return signup(); if (path === "/forgot-password") return forgot();
  login("", notice);
})().catch((error) => problem("Something went wrong", error.message, false));
