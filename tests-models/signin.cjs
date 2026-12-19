// Against a deployment that needs an account, sign in first with a test account from the environment
// (PREFLIGHT_EMAIL / PREFLIGHT_PASSWORD). On a computer running `npm start` there is no sign-in and this does nothing.
async function signIn(page) {
  await page.waitForLoadState("domcontentloaded");
  if (!/\/login/.test(page.url())) {
    await page.waitForTimeout(1500);
    if (!/\/login/.test(page.url())) return;
  }
  if (!process.env.PREFLIGHT_EMAIL) throw new Error("This deployment needs an account: set PREFLIGHT_EMAIL and PREFLIGHT_PASSWORD.");
  await page.getByLabel("Email").fill(process.env.PREFLIGHT_EMAIL);
  await page.getByLabel("Password").fill(process.env.PREFLIGHT_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/app/, { timeout: 30000 });
}
module.exports = { signIn };
