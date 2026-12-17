import type { ScanInput, ScanProgress, ScanResult } from "./types";
export declare const ENGINE_VERSION = "0.1.0";
/**
 * Compare every document with the approved facts.
 *
 * Deterministic: rules and normalisation only, no model and no network. Claim
 * extraction is cached per document, so re-scanning after a fact is edited
 * only repeats the comparison.
 */
export declare function scan(input: ScanInput, onProgress?: (progress: ScanProgress) => void): Promise<ScanResult>;
