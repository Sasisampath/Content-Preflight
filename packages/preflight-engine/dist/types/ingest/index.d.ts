import type { DocumentType, IngestFile, IngestOptions, PreflightDocument } from "../types";
import { type ParsedSource } from "./html";
/** Parse the markup or text of an HTML or text document. Also used after a correction. */
export declare function parseSource(type: DocumentType, source: string): ParsedSource;
/** Recompute pages, version and warnings for a document whose source has changed. */
export declare function rebuildFromSource(document: PreflightDocument, source: string): PreflightDocument;
/**
 * Read uploaded files into documents. Never throws for a bad file: each
 * document carries its own ingestion report instead.
 */
export declare function ingest(files: Iterable<IngestFile> | ArrayLike<IngestFile>, options?: IngestOptions): Promise<PreflightDocument[]>;
