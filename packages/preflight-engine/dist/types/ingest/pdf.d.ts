import type { DocumentWarning, IngestionReport, Page } from "../types";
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
export declare function parsePdf(bytes: Uint8Array, workerSrc?: string): Promise<ParsedPdf>;
