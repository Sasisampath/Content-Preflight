// The marketing page: it loads from this site only, fits the screen, has working calls to action, and its Pip appears.
const { test, expect } = require("@playwright/test");
test("landing page: self-hosted, no overflow, calls to action, Pip on screen", async ({ page }) => {
  const hosts = new Set(), errors = [];
  page.on("request", (r) => hosts.add(new URL(r.url()).host));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page).toHaveTitle(/preflight\./);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Ready?");
  for (const text of ["Information changes", "One change", "Meet Pip", "Publish with confidence"]) await expect(page.locator("body")).toContainText(text);
  expect(await page.locator('a[href="/signup"]').count()).toBeGreaterThan(1);
  expect(await page.locator('a[href="/login"]').count()).toBeGreaterThan(1);
  await expect.poll(() => page.locator("[data-pip] .pip-sprite").count(), { timeout: 15000 }).toBeGreaterThan(3);
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(widths[0]).toBe(widths[1]);
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } });
  expect([...hosts]).toEqual([new URL(page.url()).host]);
  expect(errors).toEqual([]);
});
