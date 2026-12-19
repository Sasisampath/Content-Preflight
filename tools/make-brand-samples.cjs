// Builds the fictional "Tidewell" brand materials used by the brand demonstration and its tests.
// Run once: node tools/make-brand-samples.cjs. Everything here is invented; no real brand is imitated.
const sharp = require("sharp");
const fs = require("node:fs");
const out = "dist/samples/brand/";
const C = { tide: "#0B3C5D", foam: "#F2F7F8", coral: "#FF6F59", kelp: "#1D8A6F", rogue: "#8E24AA" };
const font = "Helvetica Neue, Helvetica, Arial, sans-serif";
// The approved logo: a coral water drop with a wave inside, and the lowercase wordmark in deep tide.
const approvedMark = (x, y, s, word = C.tide, drop = C.coral) => `
  <g transform="translate(${x} ${y}) scale(${s})">
    <path d="M40 4 C40 4 8 42 8 64 a32 32 0 0 0 64 0 C72 42 40 4 40 4 Z" fill="${drop}"/>
    <path d="M18 62 q11 -12 22 0 t22 0" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
    <text x="92" y="76" font-family="${font}" font-weight="800" font-size="62" letter-spacing="-2" fill="${word}">tidewell</text>
  </g>`;
// An unapproved mark: a purple hexagon with a W, and a stretched italic serif wordmark in capitals.
const wrongMark = (x, y, s) => `
  <g transform="translate(${x} ${y}) scale(${s})">
    <path d="M40 6 L74 25 L74 63 L40 82 L6 63 L6 25 Z" fill="${C.kelp}"/>
    <text x="40" y="60" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="44" fill="#fff">W</text>
    <text x="90" y="70" font-family="Georgia, serif" font-style="italic" font-weight="400" font-size="50" letter-spacing="3" fill="${C.kelp}" textLength="270" lengthAdjust="spacingAndGlyphs">TIDE WELL</text>
  </g>`;
const poster = ({ mark, accent }) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500">
  <rect width="1200" height="1500" fill="${C.foam}"/>
  ${mark}
  <rect x="80" y="330" width="170" height="16" fill="${accent}"/>
  <text x="80" y="520" font-family="${font}" font-weight="800" font-size="150" letter-spacing="-5" fill="${C.tide}">Refill.</text>
  <text x="80" y="690" font-family="${font}" font-weight="800" font-size="150" letter-spacing="-5" fill="${C.tide}">Repeat.</text>
  <text x="80" y="800" font-family="${font}" font-size="46" fill="${C.tide}">Free refills for every member,</text>
  <text x="80" y="860" font-family="${font}" font-size="46" fill="${C.tide}">every day of Refill Week.</text>
  <rect x="0" y="1060" width="1200" height="440" fill="${C.tide}"/>
  <rect x="80" y="1130" width="420" height="110" rx="55" fill="${accent}"/>
  <text x="290" y="1200" text-anchor="middle" font-family="${font}" font-weight="700" font-size="44" fill="#fff">3 – 9 March</text>
  <text x="80" y="1370" font-family="${font}" font-size="38" fill="${C.foam}">Find a Tidewell station near you.</text>
</svg>`;
(async () => {
  const png = (svg, file, width) => sharp(Buffer.from(svg)).resize(width).png().toFile(out + file);
  // Logo sheets: approved (on white) and the unapproved lookalike.
  await png(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="120" viewBox="0 0 560 120"><rect width="560" height="120" fill="#fff"/>${approvedMark(20, 18, 1)}</svg>`, "tidewell-logo.png", 840);
  await png(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="120" viewBox="0 0 560 120"><rect width="560" height="120" fill="#fff"/>${wrongMark(20, 14, 1)}</svg>`, "unapproved-logo.png", 840);
  await png(poster({ mark: approvedMark(80, 120, 1.55), accent: C.coral }), "poster-correct.png", 1000);
  await png(poster({ mark: wrongMark(80, 130, 1.55), accent: C.coral }), "poster-wrong-logo.png", 1000);
  await png(poster({ mark: approvedMark(80, 120, 1.55), accent: C.rogue }), "poster-wrong-accent.png", 1000);
  console.log(fs.readdirSync(out).join("\n"));
})();
