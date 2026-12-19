// The whole product against the real Gemini and OpenAI APIs, through the local server.
// Model wording varies between runs, so these tests assert what must always hold.
const { test, expect } = require("@playwright/test");
const { signIn } = require("./signin.cjs");
const fs = require("node:fs");
const path = require("node:path");
const fixture = (name) => path.resolve("tests-models", "fixtures", name);
const visual = (name) => path.resolve("dist", "samples", "visual", name);
async function shot(page, info, name) {
  const dir = path.resolve("release-evidence", "screenshots-product", info.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(dir, name + ".png") });
}
async function pip(page, info, name) {
  // A close-up of Pip in the workspace after the transition has played.
  const dir = path.resolve("release-evidence", "pip", "in-app-" + info.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.locator("#studio .guide").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1300);
  await page.locator("#studio .guide").screenshot({ path: path.join(dir, name + ".png") });
}
// The approved character really is on screen: the Page Mascot "cube" sheets, loaded, in one sprite in the guide.
async function sprite(studio) {
  await expect(studio).toHaveAttribute("data-pip", "sprite");
  await expect(studio).toHaveAttribute("data-pip-character", "cube");
  const actor = studio.locator(".guide .pip-stage .pip-sprite");
  await expect(actor).toHaveCount(1);
  const sheets = await actor.evaluate(async (node) => Promise.all([...node.querySelectorAll(".pip-layer")].map((layer) => new Promise((resolve) => {
    const url = getComputedStyle(layer).backgroundImage.replace(/^url\("?|"?\)$/g, ""), image = new Image();
    image.onload = () => resolve({ url: url.split("/").pop(), width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ url, width: 0 });
    image.src = url;
  }))));
  expect(sheets.map((sheet) => sheet.url)).toEqual(["cube-directions.webp", "cube-reactions.webp"]);
  for (const sheet of sheets) expect(sheet.width).toBe(1080);
}
const pipState = (studio) => studio.locator(".guide .pip-stage .pip-sprite").getAttribute("data-state");
async function open(page, origin = "", intro = false) {
  const studio = page.locator("#studio");
  await page.goto(origin + "/app.html");
  await signIn(page);
  await expect(page.locator("#studio")).toBeVisible({ timeout: 30000 }); // the app page opens the workspace itself
  await expect(studio.getByRole("button", { name: "Get started" })).toBeVisible();
  // A first visit opens the introduction; most journeys here start from the main screen.
  if (intro) return studio;
  await studio.getByRole("button", { name: "Skip the introduction" }).click();
  await expect(studio.locator("#guide-title")).toHaveText("What are we checking today?");
  await sprite(studio);
  return studio;
}
const settled = (studio) => expect(studio.locator('.studio-ready:not([data-verdict="running"])')).toBeVisible();
const openCount = async (studio) => Number((await studio.locator(".studio-ready h4").innerText()).match(/(\d+) open/)?.[1] ?? 0);

test("an unfamiliar mixed workspace through the ordinary upload: rules, meaning, visuals, online evidence, correction and re-verification", async ({ page }, info) => {
  const studio = await open(page);
  await shot(page, info, "01-start-two-zones-and-pip");
  await pip(page, info, "1-start-following-the-cursor");
  await studio.locator(".drop-ref input[type=file]").setInputFiles([fixture("visitor-guide-approved.txt"), visual("approved-reference.png")]);
  const refs = studio.locator('.intake-col[data-role="reference"] .files'), shelf = studio.locator('.intake-col[data-role="content"] .files');
  await expect(refs).toContainText("visitor-guide-approved.txt");
  await expect(refs.locator(".file", { hasText: "visitor-guide-approved.txt" })).toContainText("Authoritative");
  await expect(refs.locator(".file", { hasText: "approved-reference.png" })).toContainText("Approved look");
  await expect(refs.locator(".file", { hasText: "approved-reference.png" }).locator("img")).toBeVisible(); // a real thumbnail of the uploaded image
  expect(await pipState(studio)).toBe("ack"); // Pip acknowledges a successful upload
  await studio.locator(".drop:not(.drop-ref) input[type=file]").setInputFiles([fixture("tour-flyer.html"), fixture("tour-briefing.pptx"), visual("new-version.png")]);
  await expect(shelf).toContainText("tour-briefing.pptx");
  await expect(shelf).toContainText("Slides · 3 slides, text only");
  await expect(shelf).not.toContainText("visitor-guide-approved.txt"); // references and content never share a list
  await shot(page, info, "02-references-and-content-added");
  await studio.getByRole("button", { name: "Review approved source" }).click();
  // The approved source and the approved look were taken from the reference zone; the plan says what will run.
  await expect(studio.getByLabel("Authoritative document")).toHaveValue(/.+/);
  await expect(studio.getByLabel("Approved visual reference").locator("option:checked")).toHaveText("approved-reference.png");
  const plan = studio.locator(".studio-plan");
  await expect(plan).toContainText("Meaning · OpenAI");
  await expect(plan).toContainText("1 image compared with approved-reference.png");
  await expect(plan).toContainText("Slide text only, with slide numbers");
  await expect(studio.getByText(/Slide text taken from 3 slides of the \.pptx.*Not analysed: 1 picture/)).toBeAttached();
  await shot(page, info, "03-what-will-run");
  await studio.getByRole("button", { name: "Run preflight" }).click();
  // The run has its own screen, with milestones that report only what has really happened.
  const steps = studio.locator(".milestones li");
  await expect(steps).toHaveCount(4);
  await expect(studio.locator("#guide-title")).toHaveText("Let's check your content.");
  for (const step of await steps.evaluateAll((nodes) => nodes.map((node) => node.dataset.step))) expect(["pending", "processing", "completed", "incomplete", "failed"]).toContain(step);
  await expect(studio.locator(".milestones")).not.toContainText("%");
  await shot(page, info, "04-analysis-in-progress");
  await settled(studio);
  expect(await studio.getAttribute("data-celebrated")).toBeNull(); // open findings: Pip must not have celebrated
  await expect(studio.locator(".studio-ready h4")).toContainText("Not ready to publish");
  // The deck holds a picture nobody analysed. That is listed, and counted against the verdict.
  await expect(studio.locator('.studio-ready p[data-check="gap"]').filter({ hasText: "inside slide decks" })).toBeVisible();
  await expect(studio.locator(".studio-ready h4")).toContainText(/checks? incomplete/);
  await shot(page, info, "05-publication-readiness");

  const meaning = studio.locator("#ai-meaning article"), looks = studio.locator("#ai-visual article");
  // Gemini's free tier sometimes refuses a request. The app says so and offers a retry; do what a user would.
  for (let attempt = 0; attempt < 3 && (await studio.getByRole("button", { name: "Retry the comparison" }).count()); attempt++) {
    info.annotations.push({ type: "note", description: "Gemini did not answer the comparison; pressed Retry (" + (attempt + 1) + ")." });
    await studio.getByRole("button", { name: "Retry the comparison" }).click();
    await settled(studio);
  }
  expect(await meaning.count()).toBeGreaterThanOrEqual(2);
  expect(await looks.count()).toBeGreaterThanOrEqual(3);
  const all = (await meaning.allInnerTexts()).join("\n");
  expect(all).toContain("refundable at any time"); // from the web page
  expect(all).toMatch(/tour-briefing\.pptx · Slide 2/); // from the deck, with its slide number
  expect(all).not.toContain("Guided tours run in French and English"); // same meaning, not reported
  for (const card of await meaning.all()) expect(await card.locator("blockquote mark").count()).toBe(2);
  // Readiness counts every unsettled AI finding, whatever the rules found.
  const before = await openCount(studio);
  expect(before).toBeGreaterThanOrEqual((await meaning.count()) + (await looks.count()));
  await meaning.first().scrollIntoViewIfNeeded();
  await shot(page, info, "06-ai-meaning-findings-with-evidence");
  await looks.first().scrollIntoViewIfNeeded();
  await shot(page, info, "07-ai-visual-findings-with-regions");

  // Independent online evidence for the height claim: real links or an honest "not found"; no status changes.
  const height = meaning.filter({ hasText: "300 metres" });
  if (await height.count()) {
    await height.getByRole("button", { name: "Check public sources" }).click();
    const evidence = height.locator(".studio-online");
    await expect(evidence).toBeVisible();
    const verdict = await evidence.getAttribute("data-online"), grade = await evidence.getAttribute("data-grade");
    expect(["supported", "contradicted", "not_found", "unclear"]).toContain(verdict);
    const links = await evidence.locator("a").evaluateAll((nodes) => nodes.map((node) => node.href));
    for (const href of links) expect(href).toMatch(/^https?:\/\//);
    if (["supported", "contradicted"].includes(verdict)) {
      expect(links.length).toBeGreaterThanOrEqual(1);
      expect(["evidence", "lead"]).toContain(grade);
      // "Evidence" is only ever claimed for a page whose fetched text contains the quoted words.
      const proven = evidence.locator('.studio-source-link[data-grade="evidence"]');
      if (grade === "evidence") { await expect(proven.first().locator("blockquote")).toBeVisible(); await expect(evidence.locator("small").first()).toContainText("page text confirmed"); }
      else { await expect(proven).toHaveCount(0); await expect(evidence.locator("small").first()).toContainText("research lead · not confirmed"); }
      info.annotations.push({ type: "note", description: "Online check graded: " + grade });
    } else { expect(links.length).toBe(0); expect(grade).toBe("none"); }
    await expect(evidence).toContainText("Online results never change a finding");
    expect(await openCount(studio)).toBe(before);
    await evidence.scrollIntoViewIfNeeded();
    await shot(page, info, "08-online-evidence-beside-the-finding");
  } else info.annotations.push({ type: "note", description: "The 300-metre sentence was not reported as an AI finding in this run, so the online check was not exercised." });

  // Suggested correction from OpenAI, applied to the working copy, then verified again by the real APIs.
  const refund = meaning.filter({ hasText: "refundable at any time" }).first();
  await refund.getByRole("button", { name: "Suggest a correction" }).click();
  const wording = refund.getByLabel("Corrected wording");
  await expect(wording).toBeVisible();
  expect(await wording.inputValue()).toContain("24 hours");
  await expect(studio).toHaveAttribute("data-state", "approval"); // Pip waits for the reviewer
  await pip(page, info, "5-awaiting-a-decision");
  await wording.scrollIntoViewIfNeeded();
  await shot(page, info, "09-suggested-correction");
  await refund.getByRole("button", { name: "Apply and re-verify" }).click();
  const recheck = studio.locator("[data-recheck]");
  await expect(recheck).toBeVisible();
  await settled(studio);
  await expect(recheck).toHaveAttribute("data-recheck", "cleared"); // OpenAI read the corrected sentence again and no longer reports it
  expect((await studio.locator("#ai-meaning article").allInnerTexts()).join("\n")).not.toContain("refundable at any time");
  // The whole review ran again, so the other reports may differ slightly; the count is whatever is open now.
  const after = await openCount(studio);
  expect(after).toBe((await studio.locator('#ai-meaning article[data-settled="false"]').count()) + (await studio.locator('#ai-visual article[data-settled="false"]').count()) + (await studio.locator("#studio-view > .impact-branches small[data-status=conflict], #studio-view > .impact-branches small[data-status=outdated]").count() ? 0 : 0) + Number((await studio.locator(".studio-ready p").first().innerText()).match(/(\d+) findings? open/)?.[1] ?? 0));
  await recheck.scrollIntoViewIfNeeded();
  await shot(page, info, "10-correction-re-verified");
  await expect(studio.getByRole("button", { name: /Download revision · tour-flyer\.html/ })).toBeVisible();

  // A reviewer's decision closes an item; nothing else does.
  await studio.locator("#ai-visual article").first().getByRole("button", { name: "Accept this difference" }).click();
  expect(await openCount(studio)).toBe(after - 1);
  const download = page.waitForEvent("download");
  await studio.getByRole("button", { name: "Export report", exact: true }).click();
  const report = JSON.parse(fs.readFileSync(await (await download).path(), "utf8"));
  expect(report.readiness.openItems).toBe(after - 1);
  expect(report.models.slideDecks[0]).toMatchObject({ slides: 3, picturesNotAnalysed: 1 });
  expect(report.models.geminiVisualComparisons[0].differences.filter((d) => d.reviewerDecision === "accepted").length).toBe(1);
});

test("a failed Gemini request does not block the review, and can be retried", async ({ page }, info) => {
  const studio = await open(page);
  await page.route("**/api/compare", (route) => route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "Gemini: did not answer after trying 4 models (simulated in this test). Nothing was changed; you can retry." }) }));
  await studio.getByRole("button", { name: /Partner Launch Pack/ }).click();
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  // The meaning findings arrived anyway; the visual check is shown as not done.
  expect(await studio.locator("#ai-meaning article").count()).toBeGreaterThanOrEqual(4);
  const visualRow = studio.locator(".studio-ready p", { hasText: "Visual · Gemini" });
  await expect(visualRow).toHaveAttribute("data-check", "failed");
  await expect(visualRow).toContainText("Did not finish");
  await expect(studio.locator(".studio-ready h4")).not.toContainText("No open items");
  await expect(studio.locator("#ai-visual")).toContainText("was not compared");
  await expect(studio.locator("#ai-meaning")).toContainText(/Slide \d/);
  await studio.locator(".studio-ready").scrollIntoViewIfNeeded();
  await shot(page, info, "11-a-failed-check-does-not-block");
  await page.unroute("**/api/compare");
  await studio.getByRole("button", { name: "Retry the comparison" }).click();
  await expect(studio.locator("#ai-visual article").first()).toBeVisible();
  // The retry reaches the real API. If Gemini itself is unavailable at that moment the labelled OpenAI stand-in answers, and the row says so.
  await expect(studio.locator(".studio-ready p", { hasText: /Visual · (Gemini|OpenAI \(fallback\))/ })).not.toHaveAttribute("data-check", "failed");
  await settled(studio);

  // Changing what is approved withdraws earlier reviewer decisions and checks everything again.
  const first = studio.locator("#ai-meaning article").first();
  await first.getByRole("button", { name: "Accept as written" }).click();
  await expect(studio.locator('#ai-meaning article[data-settled="true"]')).toHaveCount(1);
  await studio.getByRole("button", { name: "Review approved source" }).click();
  const authority = studio.getByLabel("Authoritative document");
  const policy = await authority.inputValue();
  await authority.selectOption({ label: "partner-webinar-deck.pptx · 9 sections" });
  await authority.selectOption(policy);
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  await expect(studio.locator('#ai-meaning article[data-settled="true"]')).toHaveCount(0);
  await expect(studio.locator('.studio-ready p[data-check="note"]').filter({ hasText: "Re-verified" })).toContainText("1 earlier reviewer decision was withdrawn");
  await studio.locator(".studio-ready").scrollIntoViewIfNeeded();
  await shot(page, info, "15-approved-source-changed-decisions-withdrawn");
});

test("changing an approved fact re-verifies every affected document, by rule and by meaning", async ({ page }, info) => {
  const studio = await open(page);
  await studio.getByRole("button", { name: /Enterprise Content Audit/ }).click();
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  const rulesBefore = Number((await studio.locator(".studio-ready p", { hasText: "Fixed rules" }).innerText()).match(/(\d+) findings? open/)?.[1] ?? 0);
  await studio.getByLabel("Growth monthly price").fill("57");
  await studio.getByRole("button", { name: "Update price and re-scan" }).click();
  await expect(studio.getByText("4 findings changed status")).toBeVisible();
  await expect(studio.locator(".studio-ready")).toHaveAttribute("data-verdict", "running"); // the meaning review started again by itself
  await settled(studio);
  const rulesAfter = Number((await studio.locator(".studio-ready p", { hasText: "Fixed rules" }).innerText()).match(/(\d+) findings? open/)?.[1] ?? 0);
  expect(rulesAfter).toBe(rulesBefore + 4); // four statements across the documents were verified, and no longer are
  await expect(studio.locator('.studio-ready p[data-check="note"]').filter({ hasText: "Re-verified" })).toContainText("You changed an approved fact");
  await expect(studio.locator(".studio-ready p", { hasText: "Meaning · OpenAI" })).not.toHaveAttribute("data-check", "running");
  // The scanned addendum cannot be read, so the verdict can never be a pass here.
  await expect(studio.locator('.studio-ready p[data-check="gap"]').filter({ hasText: "could not be read" })).toBeVisible();
  await expect(studio.locator(".studio-ready h4")).not.toContainText("No open items");
  await studio.locator(".studio-ready").scrollIntoViewIfNeeded();
  await shot(page, info, "16-approved-fact-changed-everything-re-verified");
});

test("a deck exported by a real presentation app (Keynote → PowerPoint): slide text and slide numbers", async ({ page }, info) => {
  // tests-models/fixtures/keynote-export.pptx was written by Keynote's own "Export to PowerPoint", not by a script.
  const studio = await open(page);
  await studio.locator(".drop-ref input[type=file]").setInputFiles(fixture("visitor-guide-approved.txt"));
  await studio.locator(".drop:not(.drop-ref) input[type=file]").setInputFiles(fixture("keynote-export.pptx"));
  await expect(studio.locator('.intake-col[data-role="content"] .files')).toContainText("Slides · 3 slides, text only");
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  const meaning = studio.locator("#ai-meaning");
  await expect(meaning).toContainText("The summit is open in all weather.");
  await expect(meaning).toContainText("keynote-export.pptx · Slide 2");
  await expect(meaning).toContainText("The summit may close without notice in high winds.");
  await meaning.scrollIntoViewIfNeeded();
  await shot(page, info, "20-keynote-exported-deck");
});

test("two approved text references: one is used, and the app says so unmistakably", async ({ page }, info) => {
  const studio = await open(page);
  const text = (name, body) => ({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
  await studio.locator(".drop-ref input[type=file]").setInputFiles([text("guide-2026.txt", "Visitor guide.\nTickets are refundable only up to 24 hours before the visit.\n"), text("guide-2025.txt", "Visitor guide.\nTickets are refundable up to 48 hours before the visit.\n")]);
  await studio.locator(".drop:not(.drop-ref) input[type=file]").setInputFiles([text("flyer.txt", "Tickets are refundable only up to 24 hours before the visit.\n")]);
  const warning = studio.locator(".studio-warning");
  await expect(warning).toContainText("Only one approved text source is used per review.");
  await expect(warning).toContainText("Using guide-2026.txt");
  await expect(warning).toContainText("guide-2025.txt was added as a reference too, but is checked as content");
  await warning.scrollIntoViewIfNeeded();
  await shot(page, info, "17-one-approved-source-per-review");
  await expect(studio.locator('.intake-col[data-role="reference"] .file', { hasText: "guide-2025.txt" })).toContainText("Checked as content");
  await studio.getByRole("button", { name: "Review approved source" }).click();
  await expect(studio.locator(".studio-warning")).toBeVisible();
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  await expect(studio.locator('.studio-ready p[data-check="gap"]').filter({ hasText: "extra reference was checked as content" })).toBeVisible();
  await expect(studio.locator(".studio-ready h4")).not.toContainText("No open items");
});

test("Gemini outage: OpenAI stands in, every result says so, and nothing is reported as Gemini's or as a pass", async ({ page }, info) => {
  const studio = await open(page, "http://127.0.0.1:4179"); // this server refuses every Gemini request
  await studio.getByRole("button", { name: /Partner Launch Pack/ }).click();
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  const look = studio.locator("#ai-visual");
  await expect(look).toContainText("standing in, because Gemini did not answer");
  expect(await look.locator("article").count()).toBeGreaterThanOrEqual(2);
  for (const label of await look.locator("article > small").allInnerTexts()) expect(label).toContain("requires human review");
  await expect(studio.locator('.studio-ready p[data-check="note"]').filter({ hasText: "Fallback used" })).toContainText("OpenAI did that work instead");
  await expect(studio.locator(".studio-ready p", { hasText: "Visual · OpenAI (fallback)" })).toBeVisible(); // not credited to Gemini
  await expect(studio.locator(".studio-ready p", { hasText: "Visual · Gemini" })).toHaveCount(0);
  await expect(studio.locator(".studio-ready h4")).toContainText("Not ready to publish");
  await studio.locator(".studio-ready").scrollIntoViewIfNeeded();
  await shot(page, info, "18-gemini-outage-labelled-fallback");
  await look.scrollIntoViewIfNeeded();
  await shot(page, info, "19-fallback-visual-findings");
});

test("poster photos: Gemini reads, the engine decides, OpenAI explains and words a reply the engine checks", async ({ page }, info) => {
  const studio = await open(page);
  await studio.getByRole("button", { name: /Poster Photos/ }).click();
  await expect(studio.locator(".studio-wall img")).toHaveCount(4);
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await expect(studio).toHaveAttribute("data-state", "reading"); // Pip scans while Gemini reads
  await pip(page, info, "2-scanning-while-reading");
  await expect(studio.locator(".studio-ready, #studio-error:not(:empty)").first()).toBeVisible();
  expect(await studio.locator("#studio-error").innerText()).toBe("");
  await settled(studio);
  await expect(studio.locator("#guide")).toContainText("2 findings need review."); // the same two conflicts as the PDF posters
  await expect(studio).toHaveAttribute("data-state", "conflict");
  await pip(page, info, "3-contradiction");
  const branch = (name) => studio.locator(".impact-branches button", { hasText: name }).locator("small");
  await expect(branch("poster-a-lobby")).toHaveText("verified");
  await expect(branch("poster-b-street")).toHaveText("conflict");
  await expect(branch("poster-c-campus")).toHaveText("conflict");
  await expect(branch("poster-d-developer-day")).toHaveText("verified");
  await shot(page, info, "12-poster-photos-engine-verdict");
  await studio.locator(".impact-branches button", { hasText: "poster-b-street" }).click();
  await expect(studio).toHaveAttribute("data-state", "evidence");
  await pip(page, info, "4-inspecting-evidence");
  await studio.getByRole("button", { name: "Explain in plain words" }).first().click();
  await expect(studio.locator(".studio-note").first()).toBeVisible();
  await expect(branch("poster-b-street")).toHaveText("conflict"); // explaining changes nothing
  await studio.locator(".studio-note").first().scrollIntoViewIfNeeded();
  await shot(page, info, "13-evidence-and-explanation");
  // The engine's own correction, approved by the reviewer, removes the finding; Pip celebrates a real fix.
  await studio.getByRole("button", { name: "Approve and re-scan" }).first().click();
  await expect(studio.locator(".studio-ready")).toBeVisible();
  await page.locator("#studio .guide").scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.locator("#studio .guide").screenshot({ path: path.resolve("release-evidence", "pip", info.project.name, "6-correction-landed.png") });
  await settled(studio);
  await expect(studio.locator("#guide")).toContainText("1 findings need review.");
  await studio.getByLabel("Verify an answer").fill("What time does Halcyon Developer Day 2027 start?");
  await studio.getByRole("button", { name: "Verify answer" }).click();
  await expect(studio.getByRole("heading", { name: "verified", exact: true })).toBeVisible();
  await pip(page, info, "7-verified");
  const reply = studio.locator("section .studio-note", { hasText: "Reply wording" });
  await expect(reply).toContainText(/The engine checked this wording|was withheld/);
  await reply.scrollIntoViewIfNeeded();
  await shot(page, info, "14-verified-answer-and-checked-reply");
  await studio.getByLabel("Verify an answer").fill("When does the after-party start?");
  await studio.getByRole("button", { name: "Verify answer" }).click();
  await expect(studio.getByRole("heading", { name: "insufficient evidence", exact: true })).toBeVisible(); // a model never turns an abstention into an answer
  await pip(page, info, "8-insufficient-evidence");
});

test("the introduction: Pip-led steps with pasted text, straight into a real run; navigation keeps the audit", async ({ page }, info) => {
  const studio = await open(page, "", true);
  // Brand: the approved logo in the sidebar, the approved icon as favicon.
  await expect(studio.locator(".app-brand .logo-full")).toBeVisible();
  expect(await page.locator('link[rel="icon"]').first().getAttribute("href")).toBe("brand/favicon-32.png");
  for (const file of ["brand/preflight-logo.webp", "brand/preflight-icon.png", "brand/favicon-32.png", "brand/pip/cube-directions.webp", "brand/pip/LICENSE", "vendor/preline/LICENSE", "vendor/fonts/LICENSE-fraunces"]) expect((await page.request.get("/" + file)).status(), file).toBe(200);
  await expect(studio.getByRole("heading", { name: "Create freely. Publish confidently." })).toBeVisible();
  await expect(studio.locator(".ob-welcome").getByText("Meet Pip, your content verification companion.")).toBeVisible();
  await expect(studio.locator(".ob-welcome .pip-sprite")).toHaveAttribute("data-state", "welcome");
  await shot(page, info, "21-onboarding-welcome");
  await studio.getByRole("button", { name: "Get started" }).click();
  // Step 1 · context. No account, no password: only an optional name.
  await expect(studio.locator(".ob-nav li")).toHaveCount(4);
  await expect(studio.locator('input[type="password"], input[type="email"]')).toHaveCount(0);
  await studio.getByLabel("Audit name").fill("Tower tours spring pack");
  await expect(studio.locator("#studio-title")).toHaveText("Tower tours spring pack");
  await shot(page, info, "22-onboarding-context");
  await studio.getByRole("button", { name: "Continue" }).click();
  // Step 2 · approved information, pasted.
  await expect(studio.getByRole("heading", { name: "What is approved?" })).toBeVisible();
  await studio.locator(".ob-panel:visible .paste summary").click();
  await studio.getByLabel("Approved text").fill("Tower tours visitor guide.\nTickets are refundable only up to 24 hours before the visit.\nThe summit may close without notice in high winds.\nGuided tours run in English and French.");
  await studio.getByRole("button", { name: "Add as approved reference" }).click();
  await expect(studio.locator(".ob-panel:visible .file")).toContainText("Pasted approved text.txt");
  await expect(studio.locator(".ob-panel:visible .file")).toContainText("Authoritative");
  await shot(page, info, "23-onboarding-approved-information");
  await studio.getByRole("button", { name: "Continue" }).click();
  // Step 3 · content, pasted. It lands on the content side only.
  await expect(studio.getByRole("heading", { name: "What should Pip check?" })).toBeVisible();
  await studio.locator(".ob-panel:visible .paste summary").click();
  await studio.getByLabel("Text to check").fill("Book with confidence: tickets are refundable at any time.\nThe summit is open in all weather.\nGuided tours run in English and French.");
  await studio.getByRole("button", { name: "Add as content" }).click();
  await expect(studio.locator(".ob-panel:visible .file")).toContainText("Pasted content.txt");
  await expect(studio.locator(".ob-panel:visible .file")).not.toContainText("Authoritative");
  await shot(page, info, "24-onboarding-content");
  await studio.getByRole("button", { name: "Continue" }).click();
  // Step 4 · the same files, not uploaded again, and the real plan.
  await expect(studio.getByRole("heading", { name: "Ready to run" })).toBeVisible();
  const summary = studio.locator(".ob-summary");
  await expect(summary).toContainText("Pasted approved text.txt");
  await expect(summary).toContainText("Pasted content.txt");
  await expect(studio.locator(".ob-panel:visible .studio-plan")).toContainText("Meaning · OpenAI");
  await shot(page, info, "25-onboarding-run");
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  // Real findings from the real API, on text nobody prepared.
  const meaning = studio.locator("#ai-meaning");
  await expect(meaning).toContainText("refundable at any time");
  await expect(meaning).toContainText("Pasted content.txt");
  await expect(studio.locator(".studio-ready h4")).toContainText("Not ready to publish");
  expect(await studio.getAttribute("data-celebrated")).toBeNull();
  const openItems = await openCount(studio);
  await expect(studio.locator("#nav-count")).toHaveText(String(openItems));
  await shot(page, info, "26-findings-after-onboarding");

  // Navigation moves between real screens and keeps the audit.
  const nav = (name) => studio.locator('[data-nav="' + name + '"]');
  const menu = async () => { if (await studio.locator("#nav-toggle").isVisible()) await studio.locator("#nav-toggle").click(); };
  await menu(); await nav("audit").click();
  await expect(studio.locator("#guide-title")).toHaveText("What are we checking today?");
  await expect(studio.locator('.intake-col[data-role="content"] .files')).toContainText("Pasted content.txt");
  await menu(); await nav("sources").click();
  await expect(studio.getByLabel("Authoritative document").locator("option:checked")).toContainText("Pasted approved text");
  await menu(); await nav("findings").click();
  await expect(studio.locator(".studio-ready h4")).toContainText(openItems + " open");
  await expect(meaning).toContainText("refundable at any time"); // the same findings, not a new run
  await menu(); await nav("ask").click();
  await expect(studio.getByLabel("Verify an answer")).toBeFocused();
  await expect(studio.locator("#ask-pip .pip-sprite")).toHaveCount(1);
  await shot(page, info, "27-ask-pip");
  // The exported report carries the audit's name.
  const download = page.waitForEvent("download");
  await studio.getByRole("button", { name: "Export report" }).click();
  const report = JSON.parse(fs.readFileSync(await (await download).path(), "utf8"));
  expect(report.workspace).toBe("Tower tours spring pack");
  expect(report.readiness.readyToPublish).toBe(false);

  // Collapsing the sidebar swaps the full logo for the icon (desktop only; on a phone it is a drawer).
  if (!(await studio.locator("#nav-toggle").isVisible())) {
    await studio.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(studio.locator(".app-brand .logo-icon")).toBeVisible();
    await expect(studio.locator(".app-brand .logo-full")).toBeHidden();
    await shot(page, info, "28-sidebar-collapsed");
    await studio.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(studio.locator(".app-brand .logo-full")).toBeVisible();
  }
});

test("the introduction can be skipped, is not shown twice, and leads to the examples", async ({ page }) => {
  const studio = await open(page, "", true);
  await studio.getByRole("button", { name: "Try an example" }).click();
  await expect(studio.locator("#guide-title")).toHaveText("What are we checking today?");
  await expect(studio.getByRole("button", { name: /Partner Launch Pack/ })).toBeVisible();
  await expect(studio.getByRole("button", { name: /Enterprise Content Audit/ })).toBeVisible();
  await expect(studio.getByRole("button", { name: "Run preflight" })).toBeDisabled(); // nothing to check yet
  // A returning visitor goes straight to the workspace.
  await page.reload();
  await expect(page.locator("#studio")).toBeVisible({ timeout: 30000 }); // the app page opens the workspace itself
  await expect(studio.locator("#guide-title")).toHaveText("What are we checking today?");
  await expect(studio.getByRole("button", { name: "Get started" })).toHaveCount(0);
  // And can ask for the introduction again.
  if (await studio.locator("#nav-toggle").isVisible()) await studio.locator("#nav-toggle").click();
  await studio.getByRole("button", { name: "Show the introduction" }).click();
  await expect(studio.getByRole("button", { name: "Get started" })).toBeVisible();
});

test("Pip celebrates only a clean verdict: matching content passes, and nothing else does", async ({ page }, info) => {
  const studio = await open(page);
  const text = (name, body) => ({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
  const guide = "Visitor guide.\nTickets are refundable only up to 24 hours before the visit.\nGuided tours run in English and French.\n";
  await studio.locator(".drop-ref input[type=file]").setInputFiles([text("guide.txt", guide)]);
  await studio.locator(".drop:not(.drop-ref) input[type=file]").setInputFiles([text("flyer.txt", guide)]);
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  const verdict = await studio.locator(".studio-ready").getAttribute("data-verdict"), celebrated = await studio.getAttribute("data-celebrated");
  info.annotations.push({ type: "note", description: "Identical content verdict: " + verdict });
  // Whatever the model said, the two always agree: a celebration if and only if the verdict is a clean pass.
  expect(celebrated !== null).toBe(verdict === "ready");
  if (verdict === "ready") { await expect(studio.locator("#guide")).toHaveText("No open items. Every check that applies has run."); await shot(page, info, "29-clean-verdict-pip-celebrates"); }
  // Break one check and re-run: the verdict can no longer be a pass, and Pip does not celebrate again.
  await page.route("**/api/review", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "OpenAI: service unavailable (simulated for this test)" }) }));
  const before = Number(celebrated ?? 0);
  await studio.getByRole("button", { name: "Review approved source" }).last().click();
  await studio.getByRole("button", { name: "Run preflight" }).click();
  await settled(studio);
  await expect(studio.locator(".studio-ready")).not.toHaveAttribute("data-verdict", "ready");
  expect(Number((await studio.getAttribute("data-celebrated")) ?? 0)).toBe(before);
  expect(["error", "concerned", "uncertain", "idle"]).toContain(await pipState(studio));
  await expect(studio.locator("#guide")).toContainText("This is not a pass.");
  await shot(page, info, "30-failed-check-pip-concerned-not-celebrating");
});
