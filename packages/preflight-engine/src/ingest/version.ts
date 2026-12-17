import type { Page, VersionInfo } from "../types";
import { findDates, flatten } from "../text";

const DATE_LABELS: Array<[RegExp, "date" | "effectiveDate"]> = [
  [/\beffective(?:\s+date)?(?:\s+from)?\s*:?\s*$/i, "effectiveDate"],
  [/\b(?:last\s+)?(?:updated|revised|modified|published|reviewed)(?:\s+on)?\s*:?\s*$/i, "date"],
  [/\b(?:date|issued)\s*:\s*$/i, "date"],
];

/**
 * Read version details the document states about itself. Only the opening of
 * the document is examined, so dates in the body are not mistaken for a
 * publication date. Nothing is inferred from file timestamps.
 */
export function detectVersion(pages: Page[], meta: Record<string, string>): { version: string | null; versionInfo: VersionInfo } {
  const info: VersionInfo = { label: null, date: null, effectiveDate: null, archived: false, sources: [] };
  const head = flatten(pages.slice(0, 2).map((page) => page.text).join("\n").slice(0, 900));

  const label = /\b(?:version|ver\.|edition)\s*:?\s*v?(\d+(?:\.\d+){0,2})\b/i.exec(head) ?? /\bv(\d+\.\d+(?:\.\d+)?)\b/.exec(head);
  if (label) {
    info.label = label[1];
    info.sources.push(`version "${label[0]}" in the document text`);
  }

  for (const date of findDates(head)) {
    if (!date.hasYear || date.value.includes("/")) continue;
    const before = head.slice(Math.max(0, date.start - 40), date.start);
    for (const [pattern, field] of DATE_LABELS) {
      if (!pattern.test(before)) continue;
      if (!info[field]) {
        info[field] = date.value;
        info.sources.push(`${field === "date" ? "date" : "effective date"} "${date.text}" in the document text`);
      }
      break;
    }
  }

  if (/\barchived?\b|\bhistorical reference\b|\bsuperseded\b|\bno longer current\b|\bdoes not describe current\b/i.test(head.slice(0, 500))) {
    info.archived = true;
    info.sources.push("the document describes itself as archived");
  }

  if (!info.date) {
    const stated = meta["last-modified"] ?? meta["article:modified_time"] ?? meta.date ?? meta["dc.date"];
    const match = stated ? /\d{4}-\d{2}-\d{2}/.exec(stated) : null;
    if (match) {
      info.date = match[0];
      info.sources.push("date in the HTML metadata");
    } else if (meta["pdf:modified"]) {
      info.date = meta["pdf:modified"];
      info.sources.push("modification date in the PDF metadata");
    }
  }

  const parts: string[] = [];
  if (info.label) parts.push(`v${info.label}`);
  if (info.effectiveDate) parts.push(`effective ${info.effectiveDate}`);
  if (info.date) parts.push(`dated ${info.date}`);
  if (info.archived) parts.push("archived");
  return { version: parts.length ? parts.join(" · ") : null, versionInfo: info };
}
