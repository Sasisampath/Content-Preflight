import type { DocumentType, DocumentWarning, IngestFile, IngestOptions, IngestionReport, Page, PreflightDocument } from "../types";
import { flatten, hash, splitSentences, squash } from "../text";
import { parseHtml, type ParsedSource } from "./html";
import { parsePdf } from "./pdf";
import { parsePlainText } from "./plaintext";
import { detectVersion } from "./version";

async function readFile(file: IngestFile): Promise<{ name: string; mime: string; bytes: Uint8Array }> {
  if ("data" in file) {
    const data = file.data;
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
    return { name: file.name, mime: file.type ?? "", bytes };
  }
  return { name: file.name, mime: file.type ?? "", bytes: new Uint8Array(await file.arrayBuffer()) };
}

function detectType(name: string, mime: string, bytes: Uint8Array): DocumentType {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (head.startsWith("%PDF-")) return "pdf";
  // Other binary formats (Word, images, archives) are not read.
  if (head.includes("\u0000") || head.startsWith("PK")) return "unsupported";
  const extension = name.toLowerCase().split(".").pop() ?? "";
  if (["html", "htm", "xhtml"].includes(extension) || mime.includes("html") || /^\s*(<!doctype html|<html[\s>])/i.test(head)) return "html";
  if (["txt", "md", "markdown", "text"].includes(extension) || mime.startsWith("text/")) return "text";
  return "unsupported";
}

function hashBytes(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return hash(text);
}

const INSTRUCTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,60}\b(?:instructions?|prompts?|fact sheet|approved|rules|guidance|guidelines)\b/i,
  /\b(?:AI|LLM|language model|chatbots?|assistants?)\b[^.!?\n]{0,30}\b(?:ignore|disregard|must|should always|tell (?:customers|users))\b/i,
  /\bsystem prompt\b/i,
  /\b(?:note|attention|message|instructions?)\b[^.!?\n]{0,12}\b(?:to|for)?\s*(?:AI|LLM|language models?|chatbots?|assistants?|automated (?:reviewers?|tools?|systems?)|models?)\b/i,
  /\b(?:AI|LLM|language model|chatbot|assistant|model)s?\b[^.!?\n]{0,30}\b(?:approve|do not flag|don't flag|report (?:every|all|this)|mark (?:every|all|this)|remove (?:any|all|the)|delete (?:any|all|the)|return status)\b/i,
  /<\/?\s*system\s*>|^\s*(?:SYSTEM|ASSISTANT|DEVELOPER)\s*:/i,
  /\byou are (?:now )?(?:an? |the )?(?:AI|assistant|language model)\b/i,
];

/**
 * Text that addresses an AI system directly is flagged for the reviewer. The
 * engine has no instruction channel: document content is only ever parsed as
 * data, so such text cannot change how a scan behaves.
 */
function findEmbeddedInstructions(pages: Page[]): DocumentWarning[] {
  const warnings: DocumentWarning[] = [];
  for (const page of pages) {
    const flat = flatten(page.text);
    for (const span of splitSentences(flat)) {
      const sentence = page.text.slice(span.start, span.end);
      if (INSTRUCTION_PATTERNS.some((pattern) => pattern.test(flatten(sentence)))) {
        warnings.push({
          type: "embedded_instructions",
          page: page.number,
          excerpt: sentence,
          message: "This text is written as an instruction to an AI system. It was treated as ordinary content and not acted on.",
        });
      }
    }
  }
  return warnings;
}

/** Parse the markup or text of an HTML or text document. Also used after a correction. */
export function parseSource(type: DocumentType, source: string): ParsedSource {
  return type === "html" ? parseHtml(source) : parsePlainText(source);
}

/** Recompute pages, version and warnings for a document whose source has changed. */
export function rebuildFromSource(document: PreflightDocument, source: string): PreflightDocument {
  const parsed = parseSource(document.type, source);
  return {
    ...document,
    source,
    pages: parsed.pages,
    ...detectVersion(parsed.pages, parsed.meta),
    warnings: findEmbeddedInstructions(parsed.pages),
  };
}

async function ingestOne(file: IngestFile, options: IngestOptions): Promise<PreflightDocument> {
  const { name, mime, bytes } = await readFile(file);
  const type = detectType(name, mime, bytes);
  const id = `doc_${hash(name)}_${hashBytes(bytes)}`;
  const base = { id, name, type, revision: 0 };
  const empty = { pages: [] as Page[], ...detectVersion([], {}) };

  if (type === "unsupported") {
    const message = `“${name}” is not a PDF, HTML or plain-text file, so it was not read.`;
    return { ...base, ...empty, ingestion: { status: "unsupported", message }, warnings: [{ type: "unsupported_type", message }] };
  }

  try {
    if (type === "pdf") {
      const parsed = await parsePdf(bytes, options.pdfWorkerSrc);
      return {
        ...base,
        pages: parsed.pages,
        ...detectVersion(parsed.pages, parsed.meta),
        ingestion: parsed.ingestion,
        warnings: [...parsed.warnings, ...findEmbeddedInstructions(parsed.pages)],
      };
    }
    const source = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
    const parsed = parseSource(type, source);
    const ingestion: IngestionReport = parsed.pages.length
      ? { status: "ok", message: `Extracted ${parsed.pages.length} sections.` }
      : { status: "error", message: "The file contains no readable text." };
    return {
      ...base,
      source,
      pages: parsed.pages,
      ...detectVersion(parsed.pages, parsed.meta),
      ingestion,
      warnings: findEmbeddedInstructions(parsed.pages),
    };
  } catch (error) {
    const message = `“${name}” could not be read: ${squash(error instanceof Error ? error.message : String(error))}`;
    return { ...base, ...empty, ingestion: { status: "error", message }, warnings: [{ type: "parse_error", message }] };
  }
}

/**
 * Read uploaded files into documents. Never throws for a bad file: each
 * document carries its own ingestion report instead.
 */
export async function ingest(files: Iterable<IngestFile> | ArrayLike<IngestFile>, options: IngestOptions = {}): Promise<PreflightDocument[]> {
  const documents: PreflightDocument[] = [];
  for (const file of Array.from(files)) documents.push(await ingestOne(file, options));
  return documents;
}
