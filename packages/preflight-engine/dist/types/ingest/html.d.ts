import type { Page } from "../types";
/**
 * For every character of a page's text, where it came from in the source.
 * `start[i]` is −1 for characters the extractor added (block breaks, cell
 * separators); those can never be part of an edit.
 */
export interface PageMap {
    start: number[];
    end: number[];
}
export interface ParsedSource {
    pages: Page[];
    maps: PageMap[];
    meta: Record<string, string>;
}
/**
 * Turn HTML into sections of plain text, one per heading. Markup is treated
 * purely as data: nothing is executed, and script, style and template content
 * is dropped. Text in visually hidden elements is kept, because crawlers and
 * AI systems read it too.
 */
export declare function parseHtml(source: string): ParsedSource;
/** Escape replacement text so it is inserted into HTML as text, never as markup. */
export declare function escapeHtml(text: string): string;
