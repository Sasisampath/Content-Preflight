import type { Page, PageAnnotation } from "../types";
import type { ParsedSource } from "./html";

function isHeading(line: string, previous: string | undefined, next: string | undefined): boolean {
  const text = line.trim();
  if (!text || text.length > 80) return false;
  if (/^#{1,6}\s+\S/.test(text)) return true;
  if (next !== undefined && /^(={3,}|-{3,})\s*$/.test(next.trim())) return true;
  const standsAlone = (previous === undefined || !previous.trim()) && (next === undefined || !next.trim());
  if (!standsAlone) return false;
  // ALL CAPS line, or a short numbered heading such as "2. List prices".
  if (/[A-Z]{3}/.test(text) && !/[a-z]/.test(text)) return true;
  return /^\d+(\.\d+)*[.)]?\s+[A-Z][^.!?]*$/.test(text) && text.length <= 60;
}

/** "Plan | Monthly | Annual" rows: each later cell is annotated with its column heading. */
function tableAnnotations(text: string): PageAnnotation[] {
  const annotations: PageAnnotation[] = [];
  let header: string[] | null = null;
  let offset = 0;
  for (const line of text.split("\n")) {
    if (!line.includes(" | ")) header = null;
    else if (!header) header = line.split(" | ").map((cell) => cell.replace(/^\s*\|?\s*|\s*\|?\s*$/g, ""));
    else {
      let at = offset;
      line.split(" | ").forEach((cell, column) => {
        if (column > 0 && header![column]) annotations.push({ start: at, end: at + cell.length, context: header![column] });
        at += cell.length + 3;
      });
    }
    offset += line.length + 1;
  }
  return annotations;
}

/**
 * Split plain text into sections at headings. Section text is an exact slice
 * of the source, so character offsets map straight back to the file.
 */
export function parsePlainText(source: string): ParsedSource {
  const lines: Array<{ text: string; from: number }> = [];
  let offset = 0;
  for (const text of source.split("\n")) {
    lines.push({ text, from: offset });
    offset += text.length + 1;
  }

  const starts: Array<{ from: number; label: string | null }> = [{ from: 0, label: null }];
  lines.forEach((line, index) => {
    if (!isHeading(line.text, lines[index - 1]?.text, lines[index + 1]?.text)) return;
    const label = line.text.trim().replace(/^#{1,6}\s+/, "");
    if (line.from === 0 || !source.slice(starts[starts.length - 1].from, line.from).trim()) {
      starts[starts.length - 1] = { from: line.from, label };
    } else {
      starts.push({ from: line.from, label });
    }
  });

  const pages: Page[] = [];
  const maps: ParsedSource["maps"] = [];
  starts.forEach((entry, index) => {
    let from = entry.from;
    let to = index + 1 < starts.length ? starts[index + 1].from : source.length;
    while (from < to && /\s/.test(source[from])) from++;
    while (to > from && /\s/.test(source[to - 1])) to--;
    if (to <= from) return;
    const text = source.slice(from, to);
    const annotations = tableAnnotations(text);
    pages.push({ number: pages.length + 1, label: entry.label, text, ...(annotations.length ? { annotations } : {}) });
    const start = Array.from({ length: text.length }, (_, i) => from + i);
    maps.push({ start, end: start.map((value) => value + 1) });
  });
  return { pages, maps, meta: {} };
}
