import type { DocumentType, Page } from "../types";
import { flatten, splitSentences } from "../text";
import type { Statement } from "./model";

const BULLET = /^\s*(?:[-*•·–]|\d+[.)])\s+/;

function isSubheading(line: string): boolean {
  const text = line.trim();
  if (!text || text.length > 70 || BULLET.test(text)) return false;
  if (/[.!?;,]$/.test(text) || text.includes(" | ") || /[$€£₹]/.test(text)) return false;
  return true;
}

/**
 * Break a page into statements (sentences, list items, table rows), each with
 * the context needed to work out its scope. Offsets are positions in page.text.
 */
export function statementsOf(page: Page, type: DocumentType): Statement[] {
  const flat = flatten(page.text);
  const lines: Array<{ start: number; end: number }> = [];
  let offset = 0;
  for (const line of page.text.split("\n")) {
    lines.push({ start: offset, end: offset + line.length });
    offset += line.length + 1;
  }

  // Group lines into blocks. In HTML every line is already one block element.
  // In a text file, a short capitalised line with no punctuation directly above a sentence
  // is a heading ("FEATURES", "Dates and events") even without a blank line after it.
  const headingLike = (index: number) => {
    if (type !== "text") return false;
    const text = page.text.slice(lines[index].start, lines[index].end).trim();
    const next = index + 1 < lines.length ? page.text.slice(lines[index + 1].start, lines[index + 1].end).trim() : "";
    const before = index > 0 ? page.text.slice(lines[index - 1].start, lines[index - 1].end).trim() : "";
    return text.length > 0 && text.length <= 40 && text.split(/\s+/).length <= 5 && /^[A-Z]/.test(text) && !/[.!?;:,]$/.test(text) && !/[\d$€£|]/.test(text) && /^[A-Z0-9"“(]/.test(next) && (!before || /[.!?:]$/.test(before));
  };
  const blocks: Array<{ start: number; end: number }> = [];
  let current: { start: number; end: number } | null = null;
  for (const [index, line] of lines.entries()) {
    const text = page.text.slice(line.start, line.end);
    if (!text.trim()) {
      current = null;
      continue;
    }
    const previous = current ? page.text.slice(current.start, current.end) : "";
    const startsNew = type === "html" || !current || BULLET.test(text) || /:\s*$/.test(previous) || text.includes(" | ") || previous.includes(" | ") || headingLike(index) || (index > 0 && headingLike(index - 1));
    if (startsNew) {
      current = { ...line };
      blocks.push(current);
    } else {
      current!.end = line.end;
    }
  }

  const statements: Statement[] = [];
  let subheading = "";
  const heading = page.label ?? "";
  for (const block of blocks) {
    const blockText = flat.slice(block.start, block.end);
    const singleLine = !page.text.slice(block.start, block.end).includes("\n");
    if (singleLine && isSubheading(blockText)) subheading = blockText.trim();
    for (const span of splitSentences(blockText)) {
      const start = block.start + span.start;
      const end = block.start + span.end;
      statements.push({
        page,
        start,
        end,
        text: flat.slice(start, end),
        prior: flat.slice(block.start, start),
        subheading: blockText.trim() === subheading ? "" : subheading,
        heading,
      });
    }
  }
  return statements;
}
