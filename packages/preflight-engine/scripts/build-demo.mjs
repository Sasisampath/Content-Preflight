// Builds the sample workspace: renders the brochure and the scanned addendum
// as real PDFs, then embeds every sample file in src/demo/files.generated.ts
// so getDemoWorkspace() can feed them through ingest() like any upload.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = join(root, "demo-workspace/source");
const outDir = join(root, "demo-workspace/files");
mkdirSync(outDir, { recursive: true });
const FIXED_DATE = new Date("2026-08-18T09:00:00Z");

function wrap(text, font, size, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

async function buildBrochure() {
  const spec = JSON.parse(readFileSync(join(sourceDir, "brochure.json"), "utf8"));
  const pdf = await PDFDocument.create();
  pdf.setTitle(spec.title);
  pdf.setAuthor("Halcyon Systems (fictional)");
  pdf.setCreationDate(FIXED_DATE);
  pdf.setModificationDate(FIXED_DATE);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = 64;
  spec.pages.forEach((blocks, index) => {
    const page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 812, width: 595, height: 30, color: rgb(0.16, 0.13, 0.33) });
    let y = 740;
    for (const block of blocks) {
      if (!block) {
        y -= 14;
        continue;
      }
      const heading = block.startsWith("# ") ? 1 : block.startsWith("## ") ? 2 : 0;
      const text = block.replace(/^#+ /, "");
      const size = heading === 1 ? 26 : heading === 2 ? 16 : 12;
      const font = heading ? bold : regular;
      if (heading === 2) y -= 14;
      for (const line of wrap(text, font, size, 595 - margin * 2)) {
        page.drawText(line, { x: margin, y, size, font, color: rgb(0.1, 0.1, 0.16) });
        y -= size * 1.42;
      }
      y -= heading ? size * 1.4 : 13;
    }
    page.drawText(`Halcyon Systems · Tessera Relay · ${index + 1}`, { x: margin, y: 40, size: 9, font: regular, color: rgb(0.45, 0.45, 0.5) });
  });
  return pdf.save({ useObjectStreams: false });
}

function png(width, height, pixelAt) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = pixelAt(x, y);
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// A page that is only a picture of text-like marks: what a scanner produces.
async function buildScan() {
  const width = 620;
  const height = 877;
  let seed = 11;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rows = Array.from({ length: 30 }, (_, i) => ({ y: 110 + i * 22, length: 300 + Math.floor(noise() * 220) }));
  const image = png(width, height, (x, y) => {
    const row = rows.find((r) => y >= r.y && y < r.y + 8);
    const paper = 238 + ((x >> 6) + (y >> 6)) % 3;
    if (row && x > 70 && x < 70 + row.length && (Math.floor((x - 70) / 9) + Math.floor(row.y / 22)) % 5 !== 0) return 70 + ((x >> 2) % 4) * 12;
    return paper;
  });
  const pdf = await PDFDocument.create();
  pdf.setTitle("Signed reseller addendum (scan)");
  pdf.setCreationDate(FIXED_DATE);
  pdf.setModificationDate(FIXED_DATE);
  const embedded = await pdf.embedPng(image);
  const page = pdf.addPage([595, 842]);
  page.drawImage(embedded, { x: 0, y: 0, width: 595, height: 842 });
  return pdf.save({ useObjectStreams: false });
}

const files = [
  ["tessera-relay-approved-fact-sheet.txt", "text/plain", readFileSync(join(sourceDir, "tessera-relay-approved-fact-sheet.txt"))],
  ["tessera-relay-sales-brochure.pdf", "application/pdf", Buffer.from(await buildBrochure())],
  ["tessera-relay-website.html", "text/html", readFileSync(join(sourceDir, "tessera-relay-website.html"))],
  ["partner-onboarding-guide.txt", "text/plain", readFileSync(join(sourceDir, "partner-onboarding-guide.txt"))],
  ["help-article-billing.html", "text/html", readFileSync(join(sourceDir, "help-article-billing.html"))],
  ["archived-announcement-2025-pricing.txt", "text/plain", readFileSync(join(sourceDir, "archived-announcement-2025-pricing.txt"))],
  ["signed-reseller-addendum-scan.pdf", "application/pdf", Buffer.from(await buildScan())],
];

for (const [name, , data] of files) writeFileSync(join(outDir, name), data);

const entries = files
  .map(([name, type, data]) => `  { name: ${JSON.stringify(name)}, type: ${JSON.stringify(type)}, base64: ${JSON.stringify(data.toString("base64"))} },`)
  .join("\n");
writeFileSync(
  join(root, "src/demo/files.generated.ts"),
  `// Generated by scripts/build-demo.mjs from demo-workspace/source. Do not edit.\nexport const DEMO_FILES: Array<{ name: string; type: string; base64: string }> = [\n${entries}\n];\n`,
);
console.log(files.map(([name, , data]) => `${name}  ${data.length} bytes`).join("\n"));
