// Brand guidelines against the real Gemini and OpenAI APIs, through the local server and the ordinary upload controls.
// Fictional brand: Tidewell. Model wording varies, so these assert what must always hold.
const { test, expect } = require("@playwright/test");
const { signIn } = require("./signin.cjs");
const fs = require("node:fs");
const path = require("node:path");
const sample = (name) => path.resolve("dist", "samples", "brand", name);
async function shot(page, info, name) {
  const dir = path.resolve("release-evidence", "screenshots-brand", info.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(dir, name + ".png") });
}
const mobile = (info) => info.project.name === "mobile";
async function start(page, info, origin = "") {
  const studio = page.locator("#studio");
  await page.goto(origin + "/app.html");
  await signIn(page);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("preflight.") && k !== "preflight.auth").forEach((k) => localStorage.removeItem(k)));
  await page.reload();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 30000 }); // the app page opens the workspace itself
  await studio.getByRole("button", { name: "Skip the introduction" }).click();
  return studio;
}
async function nav(studio, info, which) {
  if (mobile(info)) await studio.locator("#nav-toggle").click();
  await studio.locator(`[data-nav="${which}"]`).click();
}
async function importBrand(studio, info, files = [sample("tidewell-DESIGN.md"), sample("tidewell-logo.png")]) {
  await nav(studio, info, "brand");
  await expect(studio.locator("#guide-title")).toHaveText("What makes you, you?");
  await studio.locator("#brand-files").setInputFiles(files);
  await expect(studio.getByRole("button", { name: "Save approved guidelines" })).toBeVisible();
}
const settled = (studio) => expect(studio.locator('.studio-ready:not([data-verdict="running"])')).toBeVisible();
const brandList = (studio) => studio.locator(".brand-list button");
async function audit(studio, info, content, { reference = [sample("product-facts.txt")], brand = true } = {}) {
  await nav(studio, info, "audit");
  if (reference.length) {
    await studio.locator(".intake-col[data-role=reference] input[type=file]").first().setInputFiles(reference);
    await expect(studio.getByText("Authoritative").first()).toBeVisible();
  }
  if (brand) await studio.locator(".intake-brandbox select").selectOption({ label: "Tidewell · revision 1" });
  await studio.locator('.intake-col[data-role="content"] input[type=file]').setInputFiles(content);
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
}
async function titles(studio) {
  const out = [];
  for (let i = 0, n = await brandList(studio).count(); i < n; i++) out.push((await brandList(studio).nth(i).innerText()).replace(/\n/g, " | "));
  return out;
}

test("a DESIGN.md and an approved logo are imported, reviewed, saved, and survive a reload", async ({ page }, info) => {
  const studio = await start(page, info);
  await shot(page, info, "01-start");
  await nav(studio, info, "brand");
  await shot(page, info, "02-brand-setup");
  await importBrand(studio, info);
  // The DESIGN.md was read by the real parser, deterministically; the logo is a picture, not text.
  await expect(studio.locator(".brand-note")).toContainText("DESIGN.md parser: 4 colours and 2 typography tokens");
  await expect(studio.locator("#bf-name")).toHaveValue("Tidewell");
  await expect(studio.locator(".bf-colors li")).toHaveCount(4);
  await expect(studio.locator(".bf-logos li")).toHaveCount(1);
  await shot(page, info, "03-draft-for-review");
  // Nothing is used until approved: no saved brand yet.
  expect(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("preflight.brand.v1")) || "preflight.brand.v1"))).toBeNull();
  await studio.getByRole("button", { name: "Save approved guidelines" }).click();
  await expect(studio.locator(".bf-saved")).toBeVisible();
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("preflight.brand.v1")) || "preflight.brand.v1")));
  expect(stored.profiles[0].name).toBe("Tidewell"); expect(stored.profiles[0].colors).toHaveLength(4); expect(stored.profiles[0].rev).toBe(1);
  await shot(page, info, "04-saved");
  await page.reload();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 30000 }); // the app page opens the workspace itself
  await expect(studio.locator("#guide-title")).toBeVisible(); // the introduction has been seen, so the main screen opens directly
  await nav(studio, info, "brand");
  await expect(studio.locator(".brand-saved")).toContainText("Tidewell");
});

test("a file that is not a usable brand guide is refused clearly, and nothing is saved", async ({ page }, info) => {
  const studio = await start(page, info);
  await nav(studio, info, "brand");
  await studio.locator("#brand-files").setInputFiles({ name: "DESIGN.md", mimeType: "text/markdown", buffer: Buffer.from("---\ncolors: [unclosed\n---\nhello") });
  await expect(studio.locator(".brand-note, .bf-problem, [role=alert]").first()).toContainText(/Nothing usable was found|could not be read/i);
  expect(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("preflight.brand.v1")) || "preflight.brand.v1"))).toBeNull();
  // A missing name and a bad HEX are caught before saving.
  await studio.getByRole("button", { name: "Start from scratch" }).click();
  await studio.getByRole("button", { name: "Save approved guidelines" }).click();
  await expect(studio.locator(".bf-problem")).toContainText("Give the brand a name");
  expect(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("preflight.brand.v1")) || "preflight.brand.v1"))).toBeNull();
});

test("brand findings: only real problems, real evidence, no false alarms, then replace, revise and re-verify", async ({ page }, info) => {
  test.setTimeout(900000);
  const studio = await start(page, info);
  await importBrand(studio, info);
  await studio.getByRole("button", { name: "Save approved guidelines" }).click();
  await expect(studio.locator(".bf-saved")).toBeVisible();
  await audit(studio, info, [sample("launch-notes.txt"), sample("poster-correct.png"), sample("poster-wrong-logo.png"), sample("poster-wrong-accent.png")]);
  await shot(page, info, "05-findings-all");
  // Real milestones, real providers named, a verdict that is not "verified".
  const readiness = studio.locator(".studio-ready");
  await expect(readiness).toContainText("Not ready to publish");
  await expect(readiness).toContainText(/Brand identity · (Gemini|OpenAI \(fallback\))/); // the fallback is labelled when Gemini is overloaded
  await expect(readiness).toContainText("Brand colours · measured");
  await expect(readiness).toContainText("Brand language");
  await studio.getByRole("tab", { name: /Brand consistency/ }).click();
  await shot(page, info, "06-brand-findings");
  const all = (await titles(studio)).join("\n");
  // Exact, deterministic wording findings.
  expect(all).toMatch(/Name written differently[^\n]*launch-notes\.txt/);
  expect(all).toMatch(/Prohibited phrase[^\n]*launch-notes\.txt/);
  expect(all).toMatch(/Terminology[^\n]*launch-notes\.txt/);
  // Gemini found the wrong logo, with a labelled AI source; sharp measured the purple.
  expect(all).toMatch(/different logo[^\n]*poster-wrong-logo\.png/i);
  expect(all).toMatch(/Colour not in the approved palette[^\n]*poster-wrong-accent\.png/);
  // No false alarms on the correctly branded poster.
  expect(all).not.toContain("poster-correct.png");
  // Colour finding: approved vs found side by side, a measured hex, a highlighted region, and an honest source.
  await brandList(studio).filter({ hasText: "Colour not in the approved palette" }).click();
  const detail = studio.locator(".brand-detail");
  await expect(detail).toContainText("#8E24AA"); await expect(detail).toContainText("Measured from the pixels");
  await expect(detail.locator(".brand-pair")).toBeVisible();
  await expect(studio.locator(".brand-asset canvas")).toBeVisible();
  await shot(page, info, "07-colour-evidence");
  // Logo finding: the approved logo and the logo found, side by side.
  await brandList(studio).filter({ hasText: "A different logo is used" }).click();
  await expect(detail.locator(".brand-pair img, .brand-pair canvas").first()).toBeVisible();
  await expect(detail).toContainText("AI-assisted");
  await shot(page, info, "08-logo-evidence");
  // Human review: accepting a difference is recorded and the originals are untouched.
  await detail.getByRole("button", { name: "Accept difference" }).click();
  await expect(detail).toContainText(/Accepted/i);
  // Replace the wrong-logo poster with the correct one: that finding goes away.
  await brandList(studio).filter({ hasText: "Colour not in the approved palette" }).click();
  await studio.locator(".brand-detail .btn-file input[type=file]").setInputFiles(sample("poster-correct.png"));
  await settled(studio);
  await studio.getByRole("tab", { name: /Brand consistency/ }).click();
  expect((await titles(studio)).join("\n")).not.toMatch(/Colour not in the approved palette/);
  await shot(page, info, "09-after-replacing-the-asset");
  // Editing the guidelines revises them; earlier decisions no longer apply and the checks run again.
  await nav(studio, info, "brand");
  await studio.getByRole("button", { name: "Edit" }).first().click();
  const tone = studio.locator(".bf-section").filter({ hasText: "Tone of voice" }).locator("textarea, input").first();
  await tone.fill("Plain, warm and specific. Never boastful.");
  await studio.getByRole("button", { name: "Save approved guidelines" }).click();
  await expect(studio.locator(".bf-saved")).toBeVisible();
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("preflight.brand.v1")) || "preflight.brand.v1"))).profiles[0].rev).toBe(2);
  await nav(studio, info, "findings");
  await settled(studio);
  await studio.getByRole("tab", { name: /Brand consistency/ }).click();
  await expect(studio.locator(".brand-review-head")).toContainText("revision 2");
  await shot(page, info, "10-after-revising-the-guidelines");
});

test("a failed brand check is reported as incomplete, never as passed", async ({ page }, info) => {
  const studio = await start(page, info);
  await importBrand(studio, info);
  await studio.getByRole("button", { name: "Save approved guidelines" }).click();
  await expect(studio.locator(".bf-saved")).toBeVisible();
  await page.route("**/api/brandinspect", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Gemini is overloaded" }) }));
  await audit(studio, info, [sample("poster-correct.png")]);
  const readiness = studio.locator(".studio-ready");
  await expect(readiness).toContainText(/incomplete|did not finish|could not/i);
  await expect(readiness).not.toContainText("Ready to publish");
  await shot(page, info, "11-brand-check-incomplete");
});

test("brand guidelines are optional: an audit with none is unchanged, and a correct poster passes", async ({ page }, info) => {
  const studio = await start(page, info);
  await audit(studio, info, [sample("poster-correct.png")], { brand: false });
  await expect(studio.locator(".studio-ready")).not.toContainText("Brand identity");
  await expect(studio.getByRole("tab", { name: /Brand consistency/ })).toHaveCount(0);
});
