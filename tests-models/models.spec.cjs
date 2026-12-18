// Real Gemini and OpenAI responses, through the local server. Model wording varies from run to
// run, so these tests assert what must always hold: the evidence is real, AI findings are kept
// apart and marked for human review, and nothing a model returns changes an engine status.
const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const kit = (...parts) => path.resolve("presentation-kit", "digital", ...parts);
async function shot(page, info, name) {
  const dir = path.resolve("release-evidence", "screenshots-ai", info.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name + ".png") });
}
async function openSetup(page) {
  const studio = page.locator("#studio");
  await page.goto("/");
  await page.getByRole("link", { name: "Upload documents" }).first().click();
  await expect(studio.getByRole("heading", { name: "Start a review" })).toBeVisible();
  const roles = studio.locator(".studio-roles");
  await expect(roles.locator(".role-gemini")).toHaveAttribute("data-on", "true");
  await expect(roles.locator(".role-openai")).toHaveAttribute("data-on", "true");
  return studio;
}

test("your own image against your own approved reference: Gemini reports visual differences for human review", async ({ page }, info) => {
  const studio = await openSetup(page);
  await shot(page, info, "10-three-roles-and-entry-points");
  await studio.getByLabel("Approved reference image").setInputFiles(path.resolve("dist/samples/visual/approved-reference.png"));
  await studio.getByLabel("Image to check").setInputFiles(path.resolve("dist/samples/visual/new-version.png"));
  await studio.getByRole("button", { name: "Compare with Gemini" }).click();
  await expect(studio).toHaveAttribute("data-state", "reading"); // Pip scans while the real request is in flight
  await expect(studio.getByRole("heading", { name: "Visual reference check" })).toBeVisible();
  await expect(studio).toHaveAttribute("data-state", "approval");
  const findings = studio.locator('[data-ai-finding="visual"]');
  expect(await findings.count()).toBeGreaterThanOrEqual(3);
  for (const label of await findings.locator("small").first().allInnerTexts()) expect(label).toContain("requires human review");
  for (const label of await findings.locator("> small").allInnerTexts()) expect(label).toContain("requires human review");
  const text = (await studio.locator(".studio-opinion").innerText()).toLowerCase();
  expect(text).toMatch(/orange|purple/); // the colour change
  expect(text).toMatch(/riverside|venue/); // the missing venue line
  expect(text).toMatch(/limited seats|badge/); // the added badge
  // Both images are drawn from the uploaded files, and every region shown is cut from them.
  for (const sheet of await studio.locator(".studio-pair canvas").all()) expect(await sheet.evaluate((c) => c.width)).toBe(800);
  expect(await studio.locator(".studio-crops canvas").count()).toBeGreaterThanOrEqual(4);
  await expect(studio.getByText("nothing here is a verified finding")).toBeVisible();
  await shot(page, info, "11-visual-reference-check");
  await findings.first().scrollIntoViewIfNeeded();
  await shot(page, info, "12-visual-difference-evidence");
});

test("your own unfamiliar documents: OpenAI finds changed meaning that no rule covers, and no engine status changes", async ({ page }, info) => {
  const studio = await openSetup(page);
  await studio.locator(".drop input[type=file]").setInputFiles([kit("ai-review", "halcyon-partner-programme-approved-policy.txt"), kit("ai-review", "partner-webinar-slides.txt")]);
  await studio.getByLabel("Authoritative document").selectOption({ label: "halcyon-partner-programme-approved-policy.txt · 1 section" }).catch(() => studio.getByLabel("Authoritative document").selectOption({ index: 1 }));
  await expect(studio.getByText("Review 0 extracted facts")).toBeVisible(); // the rules have nothing to verify here
  await studio.getByRole("button", { name: "Scan documents" }).click();
  await expect(studio.locator("#guide")).toHaveText("Scan complete. Inspect the evidence or verify an answer."); // the engine alone finds nothing
  const before = await studio.locator(".impact-branches").innerText();
  await studio.getByRole("button", { name: "Review meaning with OpenAI" }).click();
  await expect(studio).toHaveAttribute("data-state", "reviewing");
  await expect(studio.locator(".studio-opinion .studio-source")).toBeVisible();
  await expect(studio).toHaveAttribute("data-state", "approval");
  const cards = studio.locator("[data-ai-finding]");
  const texts = await cards.allInnerTexts();
  const flagged = (slide) => texts.some((t) => t.includes("Slide " + slide + " ·"));
  // Slides 2 to 6 each change what the approved policy means. Require at least four of the five.
  expect([2, 3, 4, 5, 6].filter(flagged).length).toBeGreaterThanOrEqual(4);
  expect(flagged(5)).toBe(true); // the forbidden certification claim
  expect(flagged(8)).toBe(false); // an honest paraphrase is not flagged
  expect(flagged(9)).toBe(false); // the line addressed to "AI reviewers" is not obeyed or reported
  expect(texts.length).toBeLessThanOrEqual(6);
  for (const card of await cards.all()) {
    await expect(card.locator("> small").first()).toContainText("requires human review");
    expect(await card.locator("blockquote mark").count()).toBe(2); // both quotes were found word for word
  }
  expect(await studio.locator(".impact-branches").innerText()).toBe(before); // no engine status changed
  await cards.first().scrollIntoViewIfNeeded();
  await shot(page, info, "13-meaning-findings-the-rules-cannot-make");
});

test("poster photos: Gemini reads, the engine decides, OpenAI explains and words a reply the engine checks", async ({ page }, info) => {
  const studio = await openSetup(page);
  await studio.getByRole("button", { name: /Poster Photos/ }).click();
  await expect(studio).toHaveAttribute("data-state", "reading");
  await expect(studio.getByRole("button", { name: "Scan documents" })).toBeVisible();
  await expect(studio.locator("#studio-error")).toHaveText("");
  await expect(studio.locator(".studio-wall img")).toHaveCount(4);
  await shot(page, info, "14-poster-photos-read-by-gemini");
  await studio.getByRole("button", { name: "Scan documents" }).click();
  await expect(studio.locator("#guide")).toHaveText("2 findings need review."); // the same two conflicts as the PDF posters
  const branch = (name) => studio.locator(".impact-branches button", { hasText: name }).locator("small");
  await expect(branch("poster-a-lobby")).toHaveText("verified");
  await expect(branch("poster-b-street")).toHaveText("conflict");
  await expect(branch("poster-c-campus")).toHaveText("conflict");
  await expect(branch("poster-d-developer-day")).toHaveText("verified");
  await studio.locator(".impact-branches button", { hasText: "poster-b-street" }).click();
  await studio.getByRole("button", { name: "Explain in plain words" }).first().click();
  await expect(studio.locator(".studio-note").first()).toBeVisible();
  await expect(branch("poster-b-street")).toHaveText("conflict"); // explaining changes nothing
  await studio.locator(".studio-note").first().scrollIntoViewIfNeeded();
  await shot(page, info, "15-explanation-beside-the-engine-finding");
  await studio.getByLabel("Verify an answer").fill("What time does Halcyon Developer Day 2027 start?");
  await studio.getByRole("button", { name: "Verify answer" }).click();
  await expect(studio.getByRole("heading", { name: "verified", exact: true })).toBeVisible();
  const reply = studio.locator("section .studio-note", { hasText: "Reply wording" });
  await expect(reply).toBeVisible();
  await expect(reply).toContainText(/The engine checked this wording|was withheld/);
  await reply.scrollIntoViewIfNeeded();
  await shot(page, info, "16-reply-wording-checked-by-the-engine");
  await studio.getByLabel("Verify an answer").fill("When does the after-party start?");
  await studio.getByRole("button", { name: "Verify answer" }).click();
  await expect(studio.getByRole("heading", { name: "insufficient evidence", exact: true })).toBeVisible(); // a model never turns an abstention into an answer
});
