import type { ParsedSource } from "./html";
/**
 * Split plain text into sections at headings. Section text is an exact slice
 * of the source, so character offsets map straight back to the file.
 */
export declare function parsePlainText(source: string): ParsedSource;
