// Release checks for the two demonstrations. They drive the real engine in the page
// and save the screenshots in release-evidence/screenshots/<desktop|mobile>/.
const { test, expect } = require("@playwright/test");
const fs = require("node:fs/promises");
const path = require("node:path");

const kit = (...parts) => path.resolve("presentation-kit", ...parts);
const button = (d, name) => d.getByRole("button", { name, exact: true });
const doc = (d, name, status) => d.getByRole("button", { name: new RegExp(name.replace(/[.]/g, "\\.") + ".*" + status) });
async function shot(page, info, name, target) {
  const dir = path.resolve("release-evidence", process.env.PREFLIGHT_URL ? "screenshots-production" : "screenshots", info.project.name);
  await fs.mkdir(dir, { recursive: true });
  if (target) await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(dir, name + ".png") });
}
async function ask(d, question) {
  await d.getByLabel("Verify an answer").fill(question);
  await button(d, "Verify answer").click();
  return d.locator("#studio-view > section").last();
}
async function exported(page, control) {
  const ready = page.waitForEvent("download");
  await control.click();
  return fs.readFile(await (await ready).path(), "utf8");
}
async function noSidewaysScroll(page) {
  const wide = await page.evaluate(() => {
    const dialog = document.querySelector("#studio");
    return { page: document.documentElement.scrollWidth - innerWidth, dialog: dialog.scrollWidth - dialog.clientWidth };
  });
  expect(wide.page).toBeLessThanOrEqual(1);
  expect(wide.dialog).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/app.html");
});

test("landing page offers two demonstrations", async ({ page }, info) => {
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One fact.");
  await expect(page.locator("canvas#gl")).toBeAttached();
  await page.waitForTimeout(600);
  await shot(page, info, "01-landing-page");
  const cards = page.locator("#entries a");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("Event Poster Challenge");
  await expect(cards.nth(1)).toContainText("Enterprise Content Audit");
  await shot(page, info, "02-demo-entry-points", page.locator("#entries"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("Event Poster Challenge: real previews, two conflicts, exact evidence, correction and answer", async ({ page }, info) => {
  await page.getByRole("link", { name: /Event Poster Challenge/ }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByText("Review 7 extracted facts")).toBeVisible();
  // Time facts carry the day they apply to.
  await d.getByText("Review 7 extracted facts").click();
  await expect(d.locator("details[open]").first()).toContainText("10:00 AM on 14 May 2027");
  await d.getByText("Review 7 extracted facts").click();
  // Four real first pages, drawn from the PDF files.
  await expect(d.locator(".studio-wall canvas")).toHaveCount(4);
  const sizes = await d.locator(".studio-wall canvas").evaluateAll((all) => all.map((c) => c.width * c.height));
  expect(sizes.every((size) => size > 10000)).toBe(true);
  await shot(page, info, "03-poster-challenge-posters", d.locator(".studio-wall"));

  await button(d, "Scan documents").click();
  await expect(d.locator("#guide")).toHaveText("2 findings need review.");
  await expect(d).toHaveAttribute("data-state", "conflict");
  await expect(doc(d, "poster-a-lobby.pdf", "verified")).toBeVisible();
  await expect(doc(d, "poster-b-street.pdf", "conflict")).toBeVisible();
  await expect(doc(d, "poster-c-campus.pdf", "conflict")).toBeVisible();
  await expect(doc(d, "poster-d-developer-day.pdf", "verified")).toBeVisible();
  await expect(d.locator(".studio-why")).toContainText("Halcyon Developer Day 2027");
  await expect(d.locator(".studio-why")).toContainText("not Halcyon Partner Summit 2027");
  await expect(d.locator(".impact-branches canvas")).toHaveCount(4);
  await shot(page, info, "04-poster-challenge-findings", d.locator(".impact-root"));
  await shot(page, info, "04b-poster-different-event-explained", d.locator(".studio-why"));

  await doc(d, "poster-b-street.pdf", "conflict").click();
  await expect(d.getByText("Original PDF · page 1 of 1")).toBeVisible();
  await expect(d.locator("mark").first()).toHaveText("Starts 11 AM");
  await expect(d.locator("del")).toHaveText("Starts 11 AM");
  await expect(d.locator("ins")).toHaveText("Starts 10 AM");
  await expect(d.locator("blockquote").filter({ hasText: "starts at 10:00 AM and ends at 5:00 PM" }).first()).toBeVisible();
  await shot(page, info, "05-poster-exact-evidence", d.locator("#studio-view > small[data-status=conflict]").first());
  await shot(page, info, "05b-poster-proposed-correction", d.locator("del"));

  let answer = await ask(d, "What time does Halcyon Partner Summit 2027 start?");
  await expect(answer.locator("h3")).toHaveText("conflict");
  await expect(answer).toContainText("10:00 AM on 14 May 2027");
  await expect(answer.locator("blockquote").filter({ hasText: "conflicting · poster-b-street.pdf" })).toContainText("Starts 11 AM");

  await doc(d, "poster-c-campus.pdf", "conflict").click();
  await expect(d.locator("del")).toHaveText("Doors 9:30 AM");
  await expect(d.locator("ins")).toHaveText("Doors 9:00 AM");

  await doc(d, "poster-b-street.pdf", "conflict").click();
  await button(d, "Approve and re-scan").first().click();
  await expect(d.locator("#guide")).toHaveText("1 findings need review.");
  await expect(doc(d, "poster-b-street.pdf", "verified")).toBeVisible();
  answer = await ask(d, "What time does Halcyon Partner Summit 2027 start?");
  await expect(answer.locator("h3")).toHaveText("verified");
  await expect(d).toHaveAttribute("data-state", "verified");
  await expect(answer.locator("blockquote").filter({ hasText: "poster-b-street.pdf" })).toContainText("Corrected working copy");
  const patch = JSON.parse(await exported(page, button(d, "Download PDF review patch · poster-b-street.pdf")));
  expect(patch.corrections[0]).toMatchObject({ page: 1, with: "Starts 10 AM" });

  answer = await ask(d, "What time does the after-party start?");
  await expect(answer.locator("h3")).toHaveText("insufficient evidence");
  await noSidewaysScroll(page);

  // Reset, then the other demonstration opens cleanly with its own PDF previews.
  await button(d, "Reset workspace").click();
  await expect(d.getByText("Start a review")).toBeVisible();
  await button(d, "Enterprise Content Audit Seven sales and support documents checked against an approved fact sheet, with a live price change.").click();
  await expect(d.getByText("Review 31 extracted facts")).toBeVisible();
  await expect(d.locator(".studio-wall canvas")).toHaveCount(2);
});

test("Event Poster Challenge from uploaded files: the brief and four posters from the presentation kit", async ({ page }) => {
  await page.getByRole("link", { name: "Upload documents" }).click();
  const d = page.getByRole("dialog");
  const dir = kit("digital", "event-posters");
  await d.locator("input[type=file]").setInputFiles((await fs.readdir(dir)).filter((name) => !name.startsWith(".")).sort().map((name) => path.join(dir, name)));
  await d.getByLabel("Authoritative document").selectOption({ label: "halcyon-events-approved-brief.txt · 3 sections" });
  await expect(d.getByText("Review 7 extracted facts")).toBeVisible();
  await expect(d.locator(".studio-wall canvas")).toHaveCount(4);
  await button(d, "Scan documents").click();
  await expect(d.locator("#guide")).toHaveText("2 findings need review.");
  await expect(doc(d, "poster-b-street.pdf", "conflict")).toBeVisible();
  await expect(doc(d, "poster-c-campus.pdf", "conflict")).toBeVisible();
  await expect(doc(d, "poster-a-lobby.pdf", "verified")).toBeVisible();
  await expect(doc(d, "poster-d-developer-day.pdf", "verified")).toBeVisible();
  await expect(d.locator(".studio-why")).toContainText("Halcyon Developer Day 2027");
});

test("time zones are shown and never converted", async ({ page }) => {
  await page.getByRole("link", { name: "Upload documents" }).click();
  const d = page.getByRole("dialog");
  const text = (name, body) => ({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
  await d.locator("input[type=file]").setInputFiles([
    text("brief.txt", "NORTHGATE EVENTS — APPROVED BRIEF\n\nNorthgate Makers Fair 2027 takes place on 12 June 2027 at the Old Mill.\nNorthgate Makers Fair 2027 starts at 10:00 AM IST and ends at 4:00 PM IST.\n"),
    text("flyer.txt", "Northgate Makers Fair 2027 starts at 4:30 AM GMT on 12 June 2027."),
    text("banner.txt", "Northgate Makers Fair 2027 starts at 11 AM on 12 June 2027."),
  ]);
  await d.getByLabel("Authoritative document").selectOption({ index: 1 });
  await d.getByText(/Review \d extracted facts/).click();
  await expect(d.locator("details[open]").first()).toContainText("10:00 AM IST on 12 June 2027");
  await button(d, "Scan documents").click();
  await expect(doc(d, "flyer.txt", "insufficient evidence")).toBeVisible();
  await expect(doc(d, "banner.txt", "conflict")).toBeVisible();
});

test("Enterprise Content Audit: evidence, live price change, abstention, correction, sourced answer and exports", async ({ page }, info) => {
  await page.getByRole("link", { name: /Enterprise Content Audit/ }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByText("Review 31 extracted facts")).toBeVisible();
  await button(d, "Scan documents").click();
  await expect(d.locator("#guide")).toHaveText("11 findings need review.");
  await expect(doc(d, "tessera-relay-sales-brochure.pdf", "outdated")).toBeVisible();
  await shot(page, info, "06-enterprise-audit", d.locator(".impact-root"));

  await doc(d, "tessera-relay-sales-brochure.pdf", "outdated").click();
  await expect(d.getByText("Original PDF · page 6 of 12")).toBeVisible();
  await expect(d.locator("mark").first()).toContainText("$45");
  await expect(d.locator("ins")).toContainText("$49");
  await shot(page, info, "06b-enterprise-brochure-page-6-evidence", d.locator("#studio-view > small[data-status=outdated]").first());

  const question = "How much does the Growth plan cost when billed monthly?";
  let answer = await ask(d, question);
  await expect(answer.locator("h3")).toHaveText("conflict");
  await expect(answer).toContainText("$49 per user per month");

  // A price nobody prepared for.
  await d.getByLabel("Growth monthly price").fill("57");
  await button(d, "Update price and re-scan").click();
  await expect(d.getByText("4 findings changed status")).toBeVisible();
  await expect(d.locator("[data-changed-finding]")).toHaveCount(4);
  await expect(d.locator("[data-changed-finding]").filter({ hasText: "verified → conflict" })).toHaveCount(4);
  await expect(doc(d, "tessera-relay-approved-fact-sheet.txt", "conflict")).toBeVisible();
  await expect(doc(d, "tessera-relay-sales-brochure.pdf", "outdated")).toBeVisible();
  await shot(page, info, "07-live-price-change-impact", d.getByLabel("Growth monthly price"));

  // No document states $57 yet, so there is no answer.
  answer = await ask(d, question);
  await expect(answer.locator("h3")).toHaveText("insufficient evidence");
  await expect(answer.locator("blockquote")).toHaveCount(0);
  await shot(page, info, "07b-abstains-until-a-source-states-the-new-price", answer);

  // Correct one website statement; the answer comes back with that source cited.
  await doc(d, "tessera-relay-website.html", "conflict").click();
  await expect(d.locator("ins").first()).toContainText("$57");
  await shot(page, info, "08-correction-ready-to-approve", d.locator("del").first());
  await button(d, "Approve and re-scan").first().click();
  await expect(d.locator("#guide")).toContainText("findings need review.");
  await shot(page, info, "08b-after-correction-re-scan", d.locator(".impact-root"));
  answer = await ask(d, question);
  await expect(answer.locator("h3")).toHaveText("conflict");
  await expect(answer).toContainText("$57 per user per month");
  const supporting = answer.locator("blockquote").filter({ hasText: "supporting" });
  await expect(supporting).toHaveCount(1);
  await expect(supporting).toContainText("tessera-relay-website.html");
  await expect(supporting).toContainText("Corrected working copy");
  await expect(supporting).toContainText("$57");
  await shot(page, info, "09-sourced-answer-with-citation", answer);

  expect(await exported(page, button(d, "Download revision · tessera-relay-website.html"))).toContain("$57");
  const report = JSON.parse(await exported(page, button(d, "Export report")));
  expect(report.verification.status).toBe("conflict");
  expect(report.reviewLog).toHaveLength(1);
  // History did not move.
  expect(report.result.findings.filter((finding) => finding.status === "historical")).toHaveLength(6);
  await noSidewaysScroll(page);
});

test("switching demonstrations from the landing page, every brochure finding, and a fully verified answer", async ({ page }, info) => {
  await page.getByRole("link", { name: /Event Poster Challenge/ }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByText("Review 7 extracted facts")).toBeVisible();
  await button(d, "Close workspace").click();
  await page.getByRole("link", { name: /Enterprise Content Audit/ }).click();
  await expect(d.getByText("Review 31 extracted facts")).toBeVisible();
  await button(d, "Scan documents").click();
  await d.getByLabel("Inspect approved fact").selectOption({ label: "All 31 approved facts" });
  await doc(d, "tessera-relay-sales-brochure.pdf", "conflict").click();
  for (const number of [6, 7, 8, 9]) await expect(d.getByText("Original PDF · page " + number + " of 12")).toBeVisible();
  for (const quote of ["up to 25 users", "available on all plans", "within 4 business hours", "$45 per user per month"]) await expect(d.locator("del").filter({ hasText: quote })).toBeVisible();
  await expect(d.locator("#studio-view > small[data-status=historical]")).toContainText("Page 5");
  const answer = await ask(d, "How quickly does support respond to Enterprise customers with a critical issue?");
  await expect(answer.locator("h3")).toHaveText("verified");
  await expect(answer).toContainText("within 1 hour");
  await expect(answer.locator("blockquote").filter({ hasText: "approved · tessera-relay-approved-fact-sheet.txt" })).toBeVisible();
  await expect(answer.locator("blockquote").filter({ hasText: "tessera-relay-sales-brochure.pdf · Page 9" })).toBeVisible();
  await expect(d).toHaveAttribute("data-state", "verified");
  await shot(page, info, "09b-verified-answer-with-citations", answer);
});

test("both demonstrations run with every other host blocked (simulated offline)", async ({ page }) => {
  const outside = [];
  const failed = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const local = ["127.0.0.1", "localhost"].includes(url.hostname) || url.hostname === new URL(page.url()).hostname || ["blob:", "data:"].includes(url.protocol);
    if (local) return route.continue();
    outside.push(url.href);
    return route.abort();
  });
  page.on("requestfailed", (request) => failed.push(request.url() + " " + request.failure()?.errorText));
  page.on("pageerror", (error) => failed.push(String(error)));
  await page.goto("/app.html");
  failed.length = 0; // requests of the first page load, cancelled by this reload, are not failures
  await expect(page.locator("canvas#gl")).toBeAttached();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => document.fonts.check('16px "Geist"'))).toBe(true);
  expect(await page.evaluate(() => Boolean(window.gsap && window.ScrollTrigger && window.SplitText && window.Lenis))).toBe(true);

  await page.getByRole("link", { name: /Event Poster Challenge/ }).click();
  const d = page.getByRole("dialog");
  await button(d, "Scan documents").click();
  await expect(d.locator("#guide")).toHaveText("2 findings need review.");
  await expect(d.locator(".impact-branches canvas")).toHaveCount(4);
  await button(d, "Reset workspace").click();
  await button(d, "Enterprise Content Audit Seven sales and support documents checked against an approved fact sheet, with a live price change.").click();
  await button(d, "Scan documents").click();
  await expect(d.locator("#guide")).toHaveText("11 findings need review.");
  await doc(d, "tessera-relay-sales-brochure.pdf", "outdated").click();
  await expect(d.getByText("Original PDF · page 6 of 12")).toBeVisible();
  expect(outside).toEqual([]);
  expect(failed).toEqual([]);
});
