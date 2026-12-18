// Makes print/halcyon-events-approved-brief.pdf from the exact text of the tested brief.
// Run from packages/preflight-engine:  node ../../presentation-kit/verify/make-brief-pdf.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(join(process.cwd(), "package.json"));
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const kit = join(dirname(fileURLToPath(import.meta.url)), "..");
const text = readFileSync(join(kit, "digital/event-posters/halcyon-events-approved-brief.txt"), "utf8");
const pdf = await PDFDocument.create();
pdf.setTitle("Halcyon Events 2027 — Approved Event Brief");
pdf.setCreationDate(new Date("2026-12-18T00:00:00Z"));
pdf.setModificationDate(new Date("2026-12-18T00:00:00Z"));
const regular = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const page = pdf.addPage([595, 842]);
const margin = 64;
const width = 595 - margin * 2;
let y = 842 - 84;
const lines = text.split("\n");
lines.forEach((line, index) => {
  if (!line.trim()) { y -= 12; return; }
  const heading = line === line.toUpperCase() && /[A-Z]/.test(line);
  const font = heading ? bold : regular;
  const size = index === 0 ? 17 : heading ? 13 : 12;
  if (heading && index > 0) y -= 10;
  // Wrap on spaces only; no words are added, removed or changed.
  const words = line.split(" ");
  let current = "";
  const out = [];
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && current) { out.push(current); current = word; } else current = next;
  }
  out.push(current);
  for (const piece of out) { page.drawText(piece, { x: margin, y, size, font, color: rgb(0.07, 0.09, 0.15) }); y -= size * 1.5; }
});
page.drawText("Fictional sample document for the Content Preflight demonstration.", { x: margin, y: 48, size: 9, font: regular, color: rgb(0.4, 0.4, 0.45) });
writeFileSync(join(kit, "print/halcyon-events-approved-brief.pdf"), await pdf.save());
console.log("written");
