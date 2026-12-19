const { test, expect } = require("@playwright/test");
const fs = require("node:fs"), path = require("node:path");
const FAKE = "http://127.0.0.1:4192";
const shot = async (page, info, name) => { const dir = path.resolve("release-evidence", "screenshots-auth", info.project.name); fs.mkdirSync(dir, { recursive: true }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(dir, name + ".png") }); };
let n = 0;
const email = () => `person${Date.now()}${n++}@example.test`;
const PASSWORD = "correct horse battery";
const mailFor = async (request, to, type) => (await (await request.get(FAKE + "/_outbox")).json()).filter((m) => m.to === to && m.type === type).pop();
async function signUp(page, request, address) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(address); await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const mail = await mailFor(request, address, "signup"); expect(mail).toBeTruthy();
  await page.goto(mail.link); // what clicking the link in the email does
}
const workspace = (page) => page.locator("#studio");
const signedIn = async (page, address) => { await expect(workspace(page)).toBeVisible(); await expect(page.locator("#account-email")).toHaveText(address); };

test.beforeEach(async ({ request }) => { await request.get(FAKE + "/_reset"); });

test("the workspace and its endpoints are protected: a visitor without an account is sent to log in", async ({ page, request }, info) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await shot(page, info, "01-login");
  const reply = await request.post("/api/review", { data: {} });
  expect(reply.status()).toBe(401);
  for (const route of ["/login", "/signup", "/forgot-password"]) { await page.goto(route); await page.reload(); await expect(page.locator("h1")).toBeVisible(); }
  await page.goto("/signup"); await shot(page, info, "02-signup");
  await page.goto("/forgot-password"); await shot(page, info, "03-forgot");
});

test("sign up, confirm by email, land in the workspace, stay signed in, log out", async ({ page, request }, info) => {
  const address = email();
  await signUp(page, request, address);
  await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  await shot(page, info, "04-confirmed");
  await page.waitForURL(/\/app/);
  await expect(workspace(page)).toBeVisible();
  // a first visit shows the introduction
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await shot(page, info, "05-onboarding");
  await page.getByRole("button", { name: "Skip the introduction" }).click();
  if (info.project.name === "mobile") await page.locator("#nav-toggle").click();
  await signedIn(page, address);
  await shot(page, info, "06-workspace");
  // the session survives a reload and a new tab
  await page.reload(); await signedIn(page, address);
  const second = await page.context().newPage(); await second.goto("/app"); await signedIn(second, address); await second.close();
  // a signed-in visitor going to /login is told, not asked again
  await page.goto("/login"); await expect(page.getByRole("heading", { name: "You are already signed in" })).toBeVisible();
  await page.goto("/app");
  if (info.project.name === "mobile") await page.locator("#nav-toggle").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app"); await expect(page).toHaveURL(/\/login/);
});

test("wrong password, then a correct login; an unconfirmed account is told to confirm", async ({ page, request }) => {
  const address = email();
  await page.goto("/signup"); await page.getByLabel("Email").fill(address); await page.getByLabel("Password").fill(PASSWORD); await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByRole("link", { name: "Back to log in" }).click();
  await page.getByLabel("Email").fill(address); await page.getByLabel("Password").fill(PASSWORD); await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toContainText("Confirm your email");
  await page.goto((await mailFor(request, address, "signup")).link);
  await page.waitForURL(/\/app/); await page.getByRole("button", { name: "Skip the introduction" }).click({ timeout: 30000 }).catch(() => {});
  await page.context().clearCookies(); await page.evaluate(() => localStorage.clear());
  await page.goto("/login");
  await page.getByLabel("Email").fill(address); await page.getByLabel("Password").fill("not the password"); await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toContainText("do not match");
  await page.getByLabel("Password").fill(PASSWORD); await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/app/); await expect(workspace(page)).toBeVisible();
});

test("forgot and reset password, then log in with the new password", async ({ page, request }, info) => {
  const address = email();
  await signUp(page, request, address); await page.waitForURL(/\/app/);
  await page.evaluate(() => localStorage.clear()); await page.context().clearCookies();
  await page.goto("/forgot-password"); await page.getByLabel("Email").fill(address); await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("a reset link is on its way")).toBeVisible();
  const mail = await mailFor(request, address, "recovery"); expect(mail).toBeTruthy();
  await page.goto(mail.link);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await shot(page, info, "07-reset");
  await page.getByLabel("New password", { exact: true }).fill("a brand new passphrase"); await page.getByLabel("Repeat the new password").fill("a different one entirely");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("alert")).toContainText("different");
  await page.getByLabel("Repeat the new password").fill("a brand new passphrase");
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.waitForURL(/\/app/); await expect(workspace(page)).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login"); await page.getByLabel("Email").fill(address); await page.getByLabel("Password").fill(PASSWORD); await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toContainText("do not match");
  await page.getByLabel("Password").fill("a brand new passphrase"); await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/app/);
});

test("an expired or used confirmation link says so", async ({ page }) => {
  await page.goto("http://127.0.0.1:4192/auth/v1/verify?token=nope&type=signup&redirect_to=" + encodeURIComponent("http://127.0.0.1:4197/auth/callback"));
  await expect(page.getByRole("heading", { name: "That link has expired" })).toBeVisible();
});

test("one account never sees another account's brand profiles or progress on the same computer", async ({ page, request }) => {
  const a = email(), b = email();
  await signUp(page, request, a); await page.waitForURL(/\/app/);
  const skip = page.getByRole("button", { name: "Skip the introduction" }); await skip.click();
  await page.evaluate(() => { const store = { profiles: [{ id: "p1", name: "Account A brand", colors: [], logos: [], terms: [], prohibited: [], capitalization: [], rev: 1, history: [] }], selectedId: "p1" }; localStorage.setItem("preflight.brand.v1." + JSON.parse(localStorage.getItem("preflight.auth")).user.id, JSON.stringify(store)); });
  const keysA = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("preflight.") && k !== "preflight.auth"));
  expect(keysA.every((k) => /\.[0-9a-f-]{36}$/.test(k))).toBe(true); // everything of ours is keyed by account
  if (page.viewportSize().width < 800) await page.locator("#nav-toggle").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await signUp(page, request, b); await page.waitForURL(/\/app/);
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible(); // B has not seen the introduction, even though A has
  await page.getByRole("button", { name: "Skip the introduction" }).click();
  if (page.viewportSize().width < 800) await page.locator("#nav-toggle").click();
  await page.locator('[data-nav="brand"]').click();
  await expect(page.locator("body")).not.toContainText("Account A brand");
  await expect(page.locator(".brand-saved")).toHaveCount(0);
});
