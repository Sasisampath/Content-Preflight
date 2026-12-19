// Browser tests that call the real Gemini and OpenAI APIs through the local server.
// They need both keys in .env.local and are run on request:  npm run test:models
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests-models",
  timeout: 540000,
  expect: { timeout: 240000 },
  workers: 1,
  use: { baseURL: "http://127.0.0.1:4178", channel: process.platform === "darwin" ? "chrome" : undefined },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 840 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: [
    { command: "node build.mjs && node server.mjs", url: "http://127.0.0.1:4178/api/capabilities", env: { PORT: "4178", PREFLIGHT_NO_AUTH: "1" }, timeout: 120000 },
    // The same app with Gemini switched off at the server, to exercise the labelled OpenAI fallback.
    { command: "sleep 6 && node server.mjs", url: "http://127.0.0.1:4179/api/capabilities", env: { PORT: "4179", PREFLIGHT_SIMULATE_GEMINI_OUTAGE: "1", PREFLIGHT_NO_AUTH: "1" }, timeout: 120000 },
  ],
});
