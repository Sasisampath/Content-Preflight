// Prepares web assets from the approved logo and icon without redrawing them:
// the near-white background becomes transparent, the artwork is cropped to its own bounds, and sizes are exported.
// Run: node tools/make-brand-assets.cjs
const { chromium } = require("@playwright/test");
const fs = require("node:fs"), path = require("node:path");
const dir = path.resolve("dist", "brand"), src = path.join(dir, "source");
const uri = (file, type) => "data:" + type + ";base64," + fs.readFileSync(path.join(src, file)).toString("base64");
(async () => {
  const browser = await chromium.launch({ channel: process.platform === "darwin" ? "chrome" : undefined }), page = await browser.newPage();
  const out = await page.evaluate(async ({ icon, logo }) => {
    const load = (url) => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = url; });
    // Colour-to-alpha against white: composited back over white, every pixel is exactly what was supplied.
    const cut = (image, keepWhiteLeft = 0) => {
      const c = document.createElement("canvas"); c.width = image.naturalWidth; c.height = image.naturalHeight;
      const w = c.width, h = c.height;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(image, 0, 0);
      const data = g.getImageData(0, 0, w, h), p = data.data;
      let transparent = 0;
      for (let i = 3; i < p.length; i += 4) if (p[i] < 250) transparent++;
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      const grow = (i, a) => { if (a > 0.3) { const x = (i / 4) % w, y = Math.floor(i / 4 / w); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } };
      if (transparent > p.length / 40) {
        // The artwork already has a transparent background: keep every pixel as supplied.
        for (let i = 0; i < p.length; i += 4) grow(i, p[i + 3] / 255);
      } else {
        const light = (i) => 1 - Math.min(p[i], p[i + 1], p[i + 2]) / 255;
        // First pass finds the artwork's bounds, so the white tick inside the P can be told from the page.
        for (let i = 0; i < p.length; i += 4) grow(i, light(i));
        const keepUntil = x0 + (x1 - x0) * keepWhiteLeft;
        // White that touches the edge of the picture is background. White enclosed by the pink P (the tick) stays white.
        const outside = new Uint8Array(w * h), queue = [];
        const push = (x, y) => { const n = y * w + x; if (!outside[n] && light(n * 4) < 0.5) { outside[n] = 1; queue.push(n); } };
        for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
        for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
        while (queue.length) { const n = queue.pop(), x = n % w, y = (n - x) / w; if (x) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y) push(x, y - 1); if (y < h - 1) push(x, y + 1); }
        for (let n = 0; n < w * h; n++) {
          const i = n * 4, x = n % w, a = light(i);
          const keep = x < keepUntil && !outside[n] && !(outside[n - 1] || outside[n + 1] || outside[n - w] || outside[n + w]);
          if (keep) continue;
          if (a < 0.035) { p[i + 3] = 0; continue; }
          for (let k = 0; k < 3; k++) p[i + k] = Math.max(0, Math.min(255, Math.round((p[i + k] - (1 - a) * 255) / a)));
          p[i + 3] = Math.round(a * 255);
        }
        g.putImageData(data, 0, 0);
      }
      return { c, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] };
    };
    const draw = (from, box, width, height, pad = 0, fill = null) => {
      const c = document.createElement("canvas"); c.width = width; c.height = height;
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
      if (fill) { g.fillStyle = fill; g.fillRect(0, 0, width, height); }
      const scale = Math.min((width - pad * 2) / box[2], (height - pad * 2) / box[3]);
      g.drawImage(from, ...box, (width - box[2] * scale) / 2, (height - box[3] * scale) / 2, box[2] * scale, box[3] * scale);
      return c;
    };
    const a = cut(await load(icon)), b = cut(await load(logo), 0.18);
    const files = {};
    const ratio = b.box[2] / b.box[3];
    files["preflight-logo.png"] = draw(b.c, b.box, 960, Math.round(960 / ratio)).toDataURL("image/png");
    files["preflight-logo.webp"] = draw(b.c, b.box, 960, Math.round(960 / ratio)).toDataURL("image/webp", 0.95);
    const iconRatio = a.box[2] / a.box[3];
    files["preflight-icon.png"] = draw(a.c, a.box, Math.round(512 * iconRatio), 512).toDataURL("image/png");
    for (const size of [32, 48, 192, 512]) files["favicon-" + size + ".png"] = draw(a.c, a.box, size, size, Math.round(size * 0.06)).toDataURL("image/png");
    files["apple-touch-icon.png"] = draw(a.c, a.box, 180, 180, 26, "#ffffff").toDataURL("image/png");
    return { files, logo: b.box, icon: a.box };
  }, { icon: uri("preflight-icon-approved.png", "image/png"), logo: uri("preflight-logo-approved.webp", "image/webp") });
  for (const [name, data] of Object.entries(out.files)) fs.writeFileSync(path.join(dir, name), Buffer.from(data.split(",")[1], "base64"));
  console.log("logo bounds", out.logo, "icon bounds", out.icon, Object.keys(out.files).join(", "));
  await browser.close();
})();
