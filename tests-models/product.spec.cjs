// The whole product against the real Gemini and OpenAI APIs, through the local server.
// Model wording varies between runs, so these tests assert what must always hold.
const { test, expect } = require("@playwright/test");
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
  // A close-up of Pip after the transition has played, to look at the real 3D rendering in each state.
  const dir = path.resolve("release-evidence", "pip", info.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.locator("#studio .guide").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1300);
  await page.locator("#studio .guide").screenshot({ path: path.join(dir, name + ".png") });
}
async function open(page, origin = "") {
  const studio = page.locator("#studio");
  await page.goto(origin + "/");
  await page.getByRole("link", { name: "Upload documents" }).first().click();
  await expect(studio.getByRole("heading", { name: "Start a review" })).toBeVisible();
  await expect(studio).toHaveAttribute("data-pip", "original"); // the original 3D Pip, not the CSS stand-in
  await expect(studio.locator(".pip-stage canvas")).toHaveCount(1);
  return studio;
}
const settled = (studio) => expect(studio.locator('.studio-ready:not([data-verdict="running"])')).toBeVisible();
const openCount = async (studio) => Number((await studio.locator(".studio-ready h4").innerText()).match(/(\d+) open/)?.[1] ?? 0);

test("an unfamiliar mixed workspace through the ordinary upload: rules, meaning, visuals, online evidence, correction and re-verification", async ({ page }, info) => {
  const studio = await open(page);
  await shot(page, info, "01-start-two-zones-and-pip");
  await pip(page, info, "1-start-following-the-cursor");
  await studio.locator(".drop-ref input[type=file]").setInputFiles([fixture("visitor-guide-approved.txt"), visual("approved-reference.png")]);
  await expect(studio.locator(".studio-shelf")).toContainText("visitor-guide-approved.txt");
  await studio.locator(".drop:not(.drop-ref) input[type=file]").setInputFiles([fixture("tour-flyer.html"), fixture("tour-briefing.pptx"), visual("new-version.png")]);
  const shelf = studio.locator(".studio-shelf");
  await expect(shelf).toContainText("tour-briefing.pptx");
  await expect(shelf).toContainText("Slides · 3 slides, text only");
  await expect(shelf).toContainText("approved-reference.png");
  await shot(page, info, "02-references-and-content-added");
  await studio.getByRole("button", { name: "Continue" }).click();
  // The approved source and the approved look were taken from the reference zone; the plan says what will run.
  await expect(studio.getByLabel("Authoritative document")).toHaveValue(/.+/);
  await expect(studio.getByLabel("Approved visual reference").locator("option:checked")).toHaveText("approved-reference.png");
  const plan = studio.locator(".studio-plan");
  await expect(plan).toContainText("Meaning · OpenAI");
  await expect(plan).toContainText("1 image compared with approved-reference.png");
  await expect(plan).toContainText("Slide text only, with slide numbers");
  await expect(studio.getByText(/Slide text taken from 3 slides of the \.pptx.*Not analysed: 1 picture/)).toBeAttached();
  await shot(page, info, "03-what-will-run");
  await studio.getByRole("button", { name: "Scan documents" }).click();
  await expect(studio.locator(".studio-ready")).toBeVisible();
  await shot(page, info, "04-checks-running");
  await settled(studio);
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
  await studio.getByRole("button", { name: "Scan documents" }).click();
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
  await expect(visualRow).not.toHaveAttribute("data-check", "failed");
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
  await studio.getByRole("button", { name: "Scan documents" }).click();
  await settled(studio);
  await expect(studio.locator('#ai-meaning article[data-settled="true"]')).toHaveCount(0);
  await expect(studio.locator('.studio-ready p[data-check="note"]').filter({ hasText: "Re-verified" })).toContainText("1 earlier reviewer decision was withdrawn");
  await studio.locator(".studio-ready").scrollIntoViewIfNeeded();
  await shot(page, info, "15-approved-source-changed-decisions-withdrawn");
});

test("changing an approved fact re-verifies every affected document, by rule and by meaning", async ({ page }, info) => {
  const studio = await open(page);
  await studio.getByRole("button", { name: /Enterprise Content Audit/ }).click();
  await studio.getByRole("button", { name: "Scan documents" }).click();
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
  await expect(studio.locator(".studio-shelf")).toContainText("Slides · 3 slides, text only");
  await studio.getByRole("button", { name: "Continue" }).click();
  await studio.getByRole("button", { name: "Scan documents" }).click();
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
  await studio.getByRole("button", { name: "Continue" }).click();
  await expect(studio.locator(".studio-warning")).toBeVisible();
  await studio.getByRole("button", { name: "Scan documents" }).click();
  await settled(studio);
  await expect(studio.locator('.studio-ready p[data-check="gap"]').filter({ hasText: "extra reference was checked as content" })).toBeVisible();
  await expect(studio.locator(".studio-ready h4")).not.toContainText("No open items");
});

test("Gemini outage: OpenAI stands in, every result says so, and nothing is reported as Gemini's or as a pass", async ({ page }, info) => {
  const studio = await open(page, "http://127.0.0.1:4179"); // this server refuses every Gemini request
  await studio.getByRole("button", { name: /Partner Launch Pack/ }).click();
  await studio.getByRole("button", { name: "Scan documents" }).click();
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
  await studio.getByRole("button", { name: "Scan documents" }).click();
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
