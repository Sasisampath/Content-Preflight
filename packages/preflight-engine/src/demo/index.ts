import type { DemoWorkspace } from "../types";
import { extractApprovedFacts } from "../facts";
import { ingest } from "../ingest";
import { DEMO_FILES } from "./files.generated";

/** The date the sample workspace is written for. Pass it as `asOf` to get the documented results. */
export const DEMO_AS_OF = "2026-12-17";
export const DEMO_AUTHORITATIVE_FILE = "tessera-relay-approved-fact-sheet.txt";

function decode(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The sample files as they would arrive from a file picker. */
export function getDemoFiles(): Array<{ name: string; type: string; data: Uint8Array }> {
  return DEMO_FILES.map((file) => ({ name: file.name, type: file.type, data: decode(file.base64) }));
}

/**
 * A fictional workspace (Halcyon Systems' "Tessera Relay") with real
 * contradictions and deliberately tricky look-alikes.
 *
 * Nothing here is pre-computed: the files go through ingest(), and the
 * approved facts are drafted from the fact sheet by extractApprovedFacts(),
 * exactly as they would for uploaded files.
 */
export async function getDemoWorkspace(options: { pdfWorkerSrc?: string } = {}): Promise<DemoWorkspace & { asOf: string }> {
  const documents = await ingest(getDemoFiles(), options);
  const authoritative = documents.find((document) => document.name === DEMO_AUTHORITATIVE_FILE)!;
  return {
    documents,
    approvedFacts: extractApprovedFacts(authoritative, { asOf: DEMO_AS_OF }),
    authoritativeDocumentId: authoritative.id,
    suggestedQuestion: "How much does the Growth plan cost when billed monthly?",
    sampleQuestions: [
      "How much does the Growth plan cost when billed monthly?",
      "How much does the Starter plan cost?",
      "Is single sign-on available on the Starter plan?",
      "How many users does the Growth plan include?",
      "When does early-bird registration close?",
      "When will Legacy API v1 be retired?",
      "How quickly does support respond to Enterprise customers with a critical issue?",
      "How much did the Growth plan cost before October 2026?",
      "How much does it cost?",
      "What is the refund policy?",
    ],
    asOf: DEMO_AS_OF,
  };
}
