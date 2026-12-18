import type { DocumentWarning, IngestionReport, Page } from "../types";

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL: boolean;
}

let workerConfigured = false;

async function loadPdfJs(workerSrc: string | undefined) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const inBrowser = typeof window !== "undefined" && typeof document !== "undefined";
  if (inBrowser && (workerSrc || !workerConfigured) && (workerSrc || !pdfjs.GlobalWorkerOptions.workerSrc)) {
    // The prebuilt bundle ships pdf.worker.min.mjs next to itself. The URL is
    // assembled at run time so bundlers do not try to resolve it at build time.
    const sibling = "pdf.worker.min.mjs";
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc ?? new URL(sibling, import.meta.url).href;
  }
  workerConfigured = true;
  return pdfjs;
}

function pdfDate(value: unknown): string | null {
  const match = typeof value === "string" ? /D:(\d{4})(\d{2})(\d{2})/.exec(value) : null;
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** Rebuild reading-order text from positioned glyph runs: lines, then paragraphs. */
function layout(items: TextItem[]): string {
  let text = "";
  let lastY: number | null = null;
  let lastRight = 0;
  let lastHeight = 0;
  for (const item of items) {
    if (!item.str && !item.hasEOL) continue;
    const y = item.transform[5];
    const x = item.transform[4];
    const height = item.height || lastHeight || 10;
    if (lastY !== null && Math.abs(y - lastY) > height * 0.5) {
      text = text.replace(/[ \t]+$/, "");
      const gap = Math.abs(y - lastY);
      text += gap > Math.max(height, lastHeight) * 1.9 ? "\n\n" : "\n";
    } else if (lastY !== null && text && !/\s$/.test(text) && item.str && !/^\s/.test(item.str) && x - lastRight > height * 0.18) {
      text += " ";
    }
    text += item.str;
    if (item.str.trim()) {
      lastY = y;
      lastRight = x + item.width;
      lastHeight = height;
    }
  }
  return text.replace(/[ \t]+\n/g, "\n").trim();
}

export interface ParsedPdf {
  pages: Page[];
  ingestion: IngestionReport;
  warnings: DocumentWarning[];
  meta: Record<string, string>;
}

/**
 * Extract the text layer of a PDF with PDF.js. Pages without a text layer are
 * reported as needing OCR; their text is left empty rather than guessed.
 */
export async function parsePdf(bytes: Uint8Array, workerSrc?: string): Promise<ParsedPdf> {
  const pdfjs = await loadPdfJs(workerSrc);
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const pdf = await task.promise;
  const pages: Page[] = [];
  const warnings: DocumentWarning[] = [];
  const meta: Record<string, string> = {};

  try {
    const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as Record<string, unknown>;
    if (typeof info.Title === "string" && info.Title) meta.title = info.Title;
    const modified = pdfDate(info.ModDate) ?? pdfDate(info.CreationDate);
    if (modified) meta["pdf:modified"] = modified;

    const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = layout(content.items as TextItem[]);
      if (text.replace(/\s/g, "").length >= 8) {
        pages.push({ number, label: null, text });
      } else {
        const operators = await page.getOperatorList();
        const hasImage = operators.fnArray.some((fn: number) => imageOps.has(fn));
        pages.push({ number, label: null, text: "", ocrRequired: true });
        warnings.push({
          type: "ocr_required",
          page: number,
          message: hasImage
            ? `Page ${number} is a scanned image with no text layer. OCR is required to read it.`
            : `Page ${number} has no extractable text.`,
        });
      }
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }

  const unreadable = pages.filter((page) => page.ocrRequired).length;
  let ingestion: IngestionReport = { status: "ok", message: `Extracted text from ${pages.length} pages.` };
  if (unreadable === pages.length) {
    ingestion = {
      status: "ocr_required",
      message: "This PDF has no text layer (it looks scanned). OCR is required before it can be checked; no text was extracted.",
    };
  } else if (unreadable > 0) {
    ingestion = {
      status: "partial",
      message: `${unreadable} of ${pages.length} pages have no text layer and need OCR. Only the remaining pages were checked.`,
    };
  }
  return { pages, ingestion, warnings, meta };
}
