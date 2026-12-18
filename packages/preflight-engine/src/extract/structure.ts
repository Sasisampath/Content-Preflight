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
  const blocks: Array<{ start: number; end: number }> = [];
  let current: { start: number; end: number } | null = null;
  for (const line of lines) {
    const text = page.text.slice(line.start, line.end);
    if (!text.trim()) {
      current = null;
      continue;
    }
    const startsNew = type === "html" || !current || BULLET.test(text) || /:\s*$/.test(page.text.slice(current.start, current.end));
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
