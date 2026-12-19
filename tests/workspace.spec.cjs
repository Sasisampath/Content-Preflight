const { test, expect } = require("@playwright/test");
const { existsSync } = require("node:fs");
test("upload entry, focus management and workspace recovery", async ({
  page,
}) => {
  await page.route("https://**", (route) => route.abort());
  await page.goto("/app.html");
  const open = page.getByRole("link", { name: "Upload documents" });
  await open.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("input[type=file]")).toBeVisible();
  if (!existsSync("packages/preflight-engine")) {
    await dialog
      .getByRole("button", { name: "Open fictional sample workspace" })
      .click();
    await expect(dialog.getByRole("alert")).toContainText(
      "awaiting integration",
    );
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});
test("unfamiliar plain-text correction and sourced verification", async ({
  page,
}) => {
  test.skip(
    !existsSync("packages/preflight-engine"),
    "Requires the genuine engine",
  );
  await page.goto("/app.html");
  await page.getByRole("link", { name: "Upload documents" }).click();
  const dialog = page.getByRole("dialog");
  const files = ["10:00 AM", "11:00 AM"].map((value, i) => ({
    name: i ? "brochure.txt" : "policy.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The Kestrel Forum begins at " + value + "."),
  }));
  await dialog.locator("input[type=file]").setInputFiles(files);
  await dialog.getByLabel("Authoritative document").selectOption({ index: 1 });
  await dialog.getByText("Approve passage", { exact: true }).click();
  await dialog.getByText("Scan documents", { exact: true }).click();
  await dialog.getByRole("button", { name: /brochure.txt.*conflict/ }).click();
  await expect(dialog.locator("del").first()).toContainText("11:00 AM");
  await dialog.getByText("Approve and re-scan", { exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: /brochure.txt.*verified/ }),
  ).toBeVisible();
  await dialog
    .getByLabel("Verify an answer")
    .fill("When does the Kestrel Forum begin?");
  await dialog
    .getByRole("button", { name: "Verify answer", exact: true })
    .click();
  await expect(dialog.locator("section")).toContainText("10:00 AM");
  await expect(dialog.locator("section blockquote").first()).toBeVisible();
  const download = page.waitForEvent("download");
  await dialog.getByText("Export report", { exact: true }).click();
  expect((await download).suggestedFilename()).toBe("preflight-report.json");
});
