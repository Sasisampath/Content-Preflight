const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests",
  use: { baseURL: "http://127.0.0.1:4177" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 840 } } },
    {
      name: "mobile",
      use: { viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
  webServer: {
    command:
      "python3 -m http.server 4177 --bind 127.0.0.1 --directory public-build",
    url: "http://127.0.0.1:4177",
  },
});
