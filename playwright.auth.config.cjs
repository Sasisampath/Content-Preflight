// Browser tests for sign-up, confirmation, login, logout, reset and per-account data, run against a stand-in for Supabase Auth
// (tools/fake-supabase.mjs). They prove Preflight's own flow; a separate run uses a real Supabase project.
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests-auth", timeout: 90000, expect: { timeout: 15000 }, workers: 1,
  use: { baseURL: "http://127.0.0.1:4197", channel: process.platform === "darwin" ? "chrome" : undefined },
  projects: [{ name: "desktop", use: { viewport: { width: 1366, height: 840 } } }, { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true } }],
  webServer: [
    { command: "node tools/fake-supabase.mjs", url: "http://127.0.0.1:4192/_outbox", env: { FAKE_SUPABASE_PORT: "4192" } },
    { command: "node build.mjs && node server.mjs", url: "http://127.0.0.1:4197/api/capabilities", timeout: 120000, env: { PORT: "4197", SUPABASE_URL: "http://127.0.0.1:4192", SUPABASE_ANON_KEY: "test-anon-key" } },
  ],
});
