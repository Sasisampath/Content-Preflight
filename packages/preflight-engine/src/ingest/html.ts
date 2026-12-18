import { Parser } from "htmlparser2";
import { decodeHTML } from "entities";
import type { Page, PageAnnotation } from "../types";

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

const BLOCK = new Set(
  "address article aside blockquote br caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody tfoot thead tr ul".split(
    " ",
  ),
);
const SKIP = new Set(["script", "style", "noscript", "template", "svg", "head", "iframe", "object"]);
const HEADING = /^h([1-6])$/;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/gi;

interface Section {
  label: string | null;
  text: string;
  start: number[];
  end: number[];
  annotations: PageAnnotation[];
}

/**
 * Turn HTML into sections of plain text, one per heading. Markup is treated
 * purely as data: nothing is executed, and script, style and template content
 * is dropped. Text in visually hidden elements is kept, because crawlers and
 * AI systems read it too.
 */
export function parseHtml(source: string): ParsedSource {
  const sections: Section[] = [];
  const meta: Record<string, string> = {};
  const headingPath: Array<{ level: number; text: string }> = [];
  let section: Section = newSection(null);
  let skipDepth = 0;
  let inTitle = false;
  let pendingBreak = false;
  let pendingCell = false;
  let heading: { level: number; from: number } | null = null;

  // Table state: header labels by column, so each cell knows what it is a value of.
  let headers: string[] = [];
  let column = 0;
  let headerRow = false;
  let cellFrom = -1;
  let cellIsHeader = false;

  function newSection(label: string | null): Section {
    return { label, text: "", start: [], end: [], annotations: [] };
  }

  function flush(): void {
    trimEnd();
    if (section.text.length) sections.push(section);
  }

  function trimEnd(): void {
    while (section.text.length && /\s/.test(section.text[section.text.length - 1])) {
      section.text = section.text.slice(0, -1);
      section.start.pop();
      section.end.pop();
    }
  }

  function put(char: string, from: number, to: number): void {
    section.text += char;
    section.start.push(from);
    section.end.push(to);
  }

  function emit(char: string, from: number, to: number): void {
    if (/\s/.test(char)) {
      const last = section.text[section.text.length - 1];
      if (!section.text.length || last === " " || last === "\n" || pendingBreak || pendingCell) return;
      put(" ", from, to);
      return;
    }
    if (pendingCell) {
      trimEnd();
      for (const c of " | ") put(c, -1, -1);
      cellFrom = section.text.length;
    } else if (pendingBreak && section.text.length) {
      trimEnd();
      put("\n", -1, -1);
    }
    pendingBreak = false;
    pendingCell = false;
    for (const unit of char) put(unit, from, to);
  }

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (name === "meta") {
          const key = attributes.name ?? attributes.property ?? attributes["http-equiv"];
          if (key && attributes.content) meta[key.toLowerCase()] = attributes.content;
          return;
        }
        if (name === "title") inTitle = true;
        if (SKIP.has(name)) skipDepth++;
        if (skipDepth) return;

        const level = HEADING.exec(name);
        if (level) {
          flush();
          section = newSection(null);
          heading = { level: Number(level[1]), from: 0 };
        }
        if (name === "table") headers = [];
        if (name === "tr") {
          column = 0;
          headerRow = false;
        }
        if (name === "td" || name === "th") {
          if (column > 0) pendingCell = true;
          cellFrom = section.text.length;
          cellIsHeader = name === "th";
        }
        if (BLOCK.has(name)) pendingBreak = true;
      },
      ontext(raw) {
        if (inTitle) meta.title = (meta.title ?? "") + decodeHTML(raw);
        if (skipDepth) return;
        const base = parser.startIndex;
        let cursor = 0;
        const plain = (to: number) => {
          for (; cursor < to; cursor++) emit(raw[cursor], base + cursor, base + cursor + 1);
        };
        ENTITY.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = ENTITY.exec(raw))) {
          plain(match.index);
          const decoded = decodeHTML(match[0]);
          const from = base + match.index;
          for (const char of decoded) emit(char === " " ? " " : char, from, from + match[0].length);
          cursor = match.index + match[0].length;
        }
        plain(raw.length);
      },
      onclosetag(name) {
        if (name === "title") inTitle = false;
        if (SKIP.has(name)) {
          skipDepth = Math.max(0, skipDepth - 1);
          return;
        }
        if (skipDepth) return;

        if (heading && HEADING.test(name)) {
          trimEnd();
          const text = section.text.slice(heading.from);
          while (headingPath.length && headingPath[headingPath.length - 1].level >= heading.level) headingPath.pop();
          headingPath.push({ level: heading.level, text });
          section.label = headingPath.map((entry) => entry.text).join(" > ");
          heading = null;
        }
        if (name === "td" || name === "th") {
          trimEnd();
          const text = section.text.slice(cellFrom);
          if (cellIsHeader) {
            headers[column] = text;
            headerRow = true;
          } else if (headers[column] && column > 0 && text) {
            section.annotations.push({ start: cellFrom, end: section.text.length, context: headers[column] });
          }
          column++;
          pendingCell = false;
        }
        if (name === "tr" && headerRow) headerRow = false;
        if (BLOCK.has(name)) pendingBreak = true;
      },
    },
    { decodeEntities: false, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(source);
  parser.end();
  flush();

  if (meta.title) meta.title = meta.title.replace(/\s+/g, " ").trim();
  return {
    pages: sections.map((entry, index) => ({
      number: index + 1,
      label: entry.label ?? meta.title ?? null,
      text: entry.text,
      ...(entry.annotations.length ? { annotations: entry.annotations } : {}),
    })),
    maps: sections.map((entry) => ({ start: entry.start, end: entry.end })),
    meta,
  };
}

/** Escape replacement text so it is inserted into HTML as text, never as markup. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
