import type { DemoWorkspace } from "../types";
/** The date the sample workspace is written for. Pass it as `asOf` to get the documented results. */
export declare const DEMO_AS_OF = "2026-12-17";
export declare const DEMO_AUTHORITATIVE_FILE = "tessera-relay-approved-fact-sheet.txt";
/** The sample files as they would arrive from a file picker. */
export declare function getDemoFiles(): Array<{
    name: string;
    type: string;
    data: Uint8Array;
}>;
/**
 * A fictional workspace (Halcyon Systems' "Tessera Relay") with real
 * contradictions and deliberately tricky look-alikes.
 *
 * Nothing here is pre-computed: the files go through ingest(), and the
 * approved facts are drafted from the fact sheet by extractApprovedFacts(),
 * exactly as they would for uploaded files.
 */
export declare function getDemoWorkspace(options?: {
    pdfWorkerSrc?: string;
}): Promise<DemoWorkspace & {
    asOf: string;
}>;
export declare const POSTER_AS_OF = "2026-12-18";
export declare const POSTER_AUTHORITATIVE_FILE = "halcyon-events-approved-brief.txt";
/** The poster sample files as they would arrive from a file picker. */
export declare function getPosterFiles(): Array<{
    name: string;
    type: string;
    data: Uint8Array;
}>;
/**
 * A second fictional workspace for clock times: an approved event brief and
 * four one-page poster PDFs, two of which state a wrong time. Like
 * getDemoWorkspace(), nothing is pre-computed.
 *
 * The posters are PDFs with a text layer. A photograph or scan of a printed
 * poster has no text layer and would be reported as needing OCR.
 */
export declare function getPosterWorkspace(options?: {
    pdfWorkerSrc?: string;
}): Promise<DemoWorkspace & {
    asOf: string;
}>;
