// The live suites against a deployed site (real Supabase, Gemini, OpenAI). Needs PREFLIGHT_URL, PREFLIGHT_EMAIL and
// PREFLIGHT_PASSWORD (a confirmed test account). Tests that need a server with Gemini switched off are skipped here.
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests-models", timeout: 540000, expect: { timeout: 240000 }, workers: 1, grepInvert: /outage|Gemini is down|fallback/i,
  use: { baseURL: process.env.PREFLIGHT_URL || "https://content-preflight.vercel.app", channel: process.platform === "darwin" ? "chrome" : undefined },
  projects: [{ name: "desktop", use: { viewport: { width: 1366, height: 840 } } }, { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true } }],
});
