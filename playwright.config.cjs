const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests",
  // A remote deployment downloads the PDF reader (2 MB) afresh in every test; allow for the network.
  expect: { timeout: process.env.PREFLIGHT_URL ? 20000 : 5000 },
  timeout: process.env.PREFLIGHT_URL ? 90000 : 30000,
  use: { baseURL: process.env.PREFLIGHT_URL || "http://127.0.0.1:4177", channel:process.platform==="darwin"?"chrome":undefined }, workers:1,
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 840 } } },
    {
      name: "mobile",
      use: { viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
  webServer: process.env.PREFLIGHT_URL ? undefined : {
    command:
      "python3 -m http.server 4177 --bind 127.0.0.1 --directory public-build",
    url: "http://127.0.0.1:4177",
  },
});
