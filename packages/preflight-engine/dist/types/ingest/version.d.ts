import type { Page, VersionInfo } from "../types";
/**
 * Read version details the document states about itself. Only the opening of
 * the document is examined, so dates in the body are not mistaken for a
 * publication date. Nothing is inferred from file timestamps.
 */
export declare function detectVersion(pages: Page[], meta: Record<string, string>): {
    version: string | null;
    versionInfo: VersionInfo;
};
