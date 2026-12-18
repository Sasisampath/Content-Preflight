// Draws the fictional visual pair used by the "Visual reference check" demonstration.
//   node tools/make-visual-samples.cjs
// Both banners carry exactly the wording of the tested poster A. Only the look differs.
const { chromium } = require("@playwright/test");
const banner = ({ from, to, mark, venue, badge }) => `<!doctype html><body style="margin:0"><div style="width:800px;height:500px;box-sizing:border-box;padding:44px 52px;font-family:Helvetica,Arial,sans-serif;color:#fff;background:linear-gradient(135deg,${from},${to});position:relative">
<svg width="72" height="72" viewBox="0 0 72 72" style="position:absolute;right:52px;top:44px">${mark}</svg>
<div style="font-size:15px;letter-spacing:3px;opacity:.9">HALCYON SYSTEMS</div>
<div style="font-size:58px;font-weight:700;line-height:1.05;margin-top:34px">Halcyon Partner<br>Summit 2027</div>
<div style="font-size:26px;margin-top:26px">Friday 14 May 2027</div>
<div style="font-size:22px;margin-top:10px">Doors 9 AM · Starts 10 AM · Ends 5 PM</div>
${venue ? '<div style="font-size:20px;margin-top:10px;opacity:.95">Riverside Convention Centre</div>' : ""}
${badge ? '<div style="position:absolute;right:52px;bottom:70px;background:#ffe14d;color:#222;font-weight:700;font-size:18px;padding:10px 16px;border-radius:999px;transform:rotate(-6deg)">Limited seats!</div>' : ""}
<div style="position:absolute;left:52px;bottom:34px;font-size:13px;opacity:.85">Fictional sample for the Content Preflight demonstration</div></div></body>`;
(async () => {
  const browser = await chromium.launch({ channel: process.platform === "darwin" ? "chrome" : undefined });
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  const shots = {
    "approved-reference.png": { from: "#5b34d6", to: "#c05ad9", mark: '<polygon points="36,4 64,20 64,52 36,68 8,52 8,20" fill="none" stroke="#fff" stroke-width="5"/><circle cx="36" cy="36" r="9" fill="#fff"/>', venue: true, badge: false },
    "new-version.png": { from: "#d9552b", to: "#f2a03d", mark: '<circle cx="36" cy="36" r="30" fill="none" stroke="#fff" stroke-width="5"/><rect x="27" y="27" width="18" height="18" fill="#fff"/>', venue: false, badge: true },
  };
  for (const [name, options] of Object.entries(shots)) {
    await page.setContent(banner(options));
    await page.screenshot({ path: "dist/samples/visual/" + name });
  }
  await browser.close();
})();
