// Builds the optimised images used by dist/index.html (the landing page).
// Real product screenshots (release-evidence) are cropped to the panel that matters and written as .webp
// under dist/landing/img/. The white-on-black logo is a recoloured copy of dist/brand/preflight-logo.png.
const sharp = require("sharp");
const path = require("node:path");
const fs = require("node:fs");
const root = path.join(__dirname, "..");
const out = path.join(root, "dist", "landing", "img");
fs.mkdirSync(out, { recursive: true });
const P = "release-evidence/screenshots-product/desktop/", B = "release-evidence/screenshots-brand/desktop/";
// [output name, source, left, top, width, height]
const crops = [
  ["ui-intake", P + "01-start-two-zones-and-pip.png", 300, 140, 1010, 520],
  ["ui-findings", P + "06-ai-meaning-findings-with-evidence.png", 340, 200, 950, 633],
  ["ui-slide", P + "20-keynote-exported-deck.png", 340, 225, 950, 470],
  ["ui-images", P + "07-ai-visual-findings-with-regions.png", 340, 115, 950, 700],
  ["ui-brand", B + "05-findings-all.png", 340, 330, 950, 485],
  ["ui-colour", B + "07-colour-evidence.png", 340, 115, 950, 633],
  ["ui-correction", P + "09-suggested-correction.png", 340, 115, 950, 633],
  ["ui-reverified", P + "10-correction-re-verified.png", 340, 200, 950, 633],
  ["ui-readiness", P + "05-publication-readiness.png", 340, 350, 950, 350],
];
(async () => {
  for (const [name, src, left, top, width, height] of crops) {
    const file = path.join(out, name + ".webp");
    await sharp(path.join(root, src)).extract({ left, top, width, height }).webp({ quality: 82, effort: 5 }).toFile(file);
    console.log(name, (fs.statSync(file).size / 1024).toFixed(0) + " KB", width + "x" + height);
  }
  // Logo for dark backgrounds: the black lettering becomes paper white, the pink mark and dot are kept.
  const { data, info } = await sharp(path.join(root, "dist/brand/preflight-logo.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const pink = r - g > 60; // pink pixels are far redder than green
    if (!pink) { data[i] = 250; data[i + 1] = 249; data[i + 2] = 247; }
  }
  const light = sharp(data, { raw: info });
  await light.clone().png({ compressionLevel: 9 }).toFile(path.join(out, "preflight-logo-light.png"));
  await light.clone().resize({ width: 480 }).webp({ quality: 90, alphaQuality: 100 }).toFile(path.join(out, "preflight-logo-light.webp"));
  console.log("logo-light done");
})();
