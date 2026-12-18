import type * as Engine from "../src";
import type { ApprovedFact, Finding, PreflightDocument, ScanResult } from "../src";

// ?built loads the bundle from dist/ (what a static site would use); otherwise the source.
const built = new URLSearchParams(location.search).has("built");
const bundle = "/dist/preflight-engine.js";
const engine: typeof Engine = built ? await import(/* @vite-ignore */ bundle) : await import("../src");
const pdfWorkerSrc = built ? undefined : (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Child = Node | string | null | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = String(value);
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value as EventListener);
    else (node as unknown as Record<string, unknown>)[key] = value;
  }
  for (const child of children) if (child) node.append(child);
  return node;
}
const tag = (status: string) => h("span", { class: `tag ${status}` }, status.replace("_", " "));

const state = {
  documents: [] as PreflightDocument[],
  facts: [] as ApprovedFact[],
  authority: "",
  result: null as ScanResult | null,
  previous: new Map<string, string>(),
  sampleQuestions: [] as string[],
};
// Exposed for checks from the browser console.
Object.assign(window, { preflight: { engine, state } });

$("mode").textContent += built ? " Running the built bundle from dist/." : " Running from source.";
($("asof") as HTMLInputElement).value = new Date().toISOString().slice(0, 10);
const asOf = () => ($("asof") as HTMLInputElement).value || undefined;

function renderDocuments() {
  $("documents").replaceChildren(
    h(
      "table",
      {},
      h("tr", {}, h("th", {}, "Document"), h("th", {}, "Type"), h("th", {}, "Pages"), h("th", {}, "Version"), h("th", {}, "Ingestion")),
      ...state.documents.map((doc) =>
        h(
          "tr",
          {},
          h("td", {}, doc.name, doc.revision > 0 ? h("span", { class: "muted" }, ` (working copy, revision ${doc.revision})`) : null),
          h("td", {}, doc.type),
          h("td", {}, String(doc.pages.length)),
          h("td", {}, doc.version ?? "—", doc.versionInfo.archived ? " (archived)" : ""),
          h("td", {}, doc.ingestion.status, doc.ingestion.status === "ok" ? null : h("div", { class: "muted" }, doc.ingestion.message), ...doc.warnings.map((warning) => h("div", { class: "muted" }, `⚠ ${warning.message}`))),
        ),
      ),
    ),
  );
  const select = $("authority") as HTMLSelectElement;
  select.replaceChildren(...state.documents.filter((doc) => doc.ingestion.status === "ok").map((doc) => h("option", { value: doc.id, selected: doc.id === state.authority }, doc.name)));
}

function renderFacts() {
  $("facts").replaceChildren(
    h(
      "table",
      {},
      h("tr", {}, h("th", {}, "Category"), h("th", {}, "Scope"), h("th", {}, "Attribute"), h("th", {}, "Value"), h("th", {}, "Reads as")),
      ...state.facts.map((fact) => {
        const editable = typeof fact.value === "number" || fact.category === "date" || fact.category === "time";
        const input = h("input", {
          value: String(fact.value),
          disabled: !editable,
          ariaLabel: `Value for ${fact.attribute} ${fact.scope.plan ?? fact.subject}`,
          onchange: () => {
            const raw = input.value.trim();
            const value = typeof fact.value === "number" ? Number(raw) : raw;
            if (typeof value === "number" && !Number.isFinite(value)) return void (input.value = String(fact.value));
            state.facts = state.facts.map((entry) => (entry.id === fact.id ? { ...entry, value } : entry));
            renderFacts();
            void runScan();
          },
        });
        const scope = [fact.scope.plan, fact.scope.billingPeriod, fact.scope.currency, fact.scope.severity].filter(Boolean).join(" · ") || fact.subject;
        return h(
          "tr",
          {},
          h("td", {}, fact.category),
          h("td", {}, scope, fact.effectiveUntil ? h("div", { class: "muted" }, `until ${fact.effectiveUntil}`) : null),
          h("td", {}, fact.attribute),
          h("td", {}, fact.category === "feature" ? (fact.value ? "available" : "not available") : input),
          h("td", {}, engine.describeFact(fact), engine.evidenceSupports(fact) ? null : h("div", { class: "muted" }, "edited: no longer backed by its source excerpt")),
        );
      }),
    ),
  );
}

function renderFindings() {
  const result = state.result;
  if (!result) return;
  const showVerified = ($("show-verified") as HTMLInputElement).checked;
  const names = new Map(state.documents.map((doc) => [doc.id, doc]));
  const counts = result.summary.counts;
  $("summary").replaceChildren(
    h("div", {}, `${result.summary.claimsChecked} statements checked in ${result.summary.documentsScanned} documents against ${result.summary.factsChecked} approved facts, in ${result.summary.durationMs} ms. Deterministic rules, no model.`),
    h("div", { class: "row", style: "margin-top:6px" }, ...Object.entries(counts).map(([status, count]) => h("span", {}, tag(status), ` ${count}`))),
    h(
      "table",
      { style: "margin-top:8px" },
      ...result.documentStatuses.map((status) => h("tr", {}, h("td", {}, names.get(status.documentId)!.name), h("td", {}, tag(status.status)), h("td", { class: "muted" }, status.reason ?? ""))),
    ),
  );
  const shown = result.findings.filter((finding) => showVerified || finding.status !== "verified");
  $("findings").replaceChildren(
    ...shown.map((finding) => {
      const doc = names.get(finding.documentId)!;
      const before = state.previous.get(finding.id);
      const changed = before !== undefined && before !== finding.status;
      const where = doc.type === "pdf" ? `page ${finding.page}` : (doc.pages.find((page) => page.number === finding.page)?.label ?? `section ${finding.page}`);
      return h(
        "div",
        { class: `finding${changed ? " changed" : ""}` },
        h("div", { class: "row small" }, tag(finding.status), h("strong", {}, doc.name), h("span", { class: "muted" }, where), changed ? h("span", { class: "muted" }, `was ${before!.replace("_", " ")}`) : null),
        h("blockquote", {}, finding.excerpt),
        h("div", { class: "small" }, finding.reason),
        finding.approvedExcerpt ? h("div", { class: "small muted" }, `Approved source: “${finding.approvedExcerpt}”`) : null,
        finding.proposedCorrection ? h("blockquote", { class: "fix" }, finding.proposedCorrection) : null,
        finding.proposedCorrection ? h("button", { onclick: () => void fix(finding) }, doc.type === "pdf" ? "Approve correction (working copy + patch)" : "Approve correction") : null,
      );
    }),
  );
  if (!shown.length) $("findings").append(h("div", { class: "muted" }, "Nothing to review."));
}

function renderExports() {
  const revised = state.documents.filter((doc) => doc.corrections?.length);
  if (!revised.length) return;
  $("exports").replaceChildren(
    ...revised.flatMap((doc) =>
      [engine.exportDocument(doc), engine.exportCorrections(doc)].map((file) =>
        h(
          "div",
          { style: "margin-bottom:10px" },
          h("div", { class: "row" }, h("a", { href: URL.createObjectURL(new Blob([file.content], { type: file.mimeType })), download: file.filename }, file.filename)),
          h("div", { class: "muted" }, file.description),
        ),
      ),
    ),
  );
}

async function runScan(remember = true) {
  if (remember && state.result) state.previous = new Map(state.result.findings.map((finding) => [finding.id, finding.status]));
  state.result = await engine.scan({ documents: state.documents, approvedFacts: state.facts, asOf: asOf() });
  renderFindings();
}

async function fix(finding: Finding) {
  try {
    state.documents = await engine.applyFix({ documents: state.documents, finding, replacementText: finding.proposedCorrection! });
    renderDocuments();
    renderExports();
    await runScan();
  } catch (error) {
    alert(error instanceof Error ? error.message : String(error));
  }
}

function draftFacts() {
  const authority = state.documents.find((doc) => doc.id === state.authority);
  state.facts = authority ? engine.extractApprovedFacts(authority, { asOf: asOf() }) : [];
  state.previous = new Map();
  renderFacts();
}

function renderSamples() {
  $("samples").replaceChildren(
    ...state.sampleQuestions.map((question) =>
      h("button", { class: "small", onclick: () => { ($("question") as HTMLInputElement).value = question; void ask(); } }, question),
    ),
  );
}

async function ask() {
  const question = ($("question") as HTMLInputElement).value.trim();
  if (!question) return;
  const result = await engine.verifyAnswer({ question, documents: state.documents, approvedFacts: state.facts, asOf: asOf() });
  $("answer").replaceChildren(
    h("div", { class: "row" }, tag(result.status), h("strong", {}, result.answer ?? "No answer given.")),
    h("div", { class: "small", style: "margin:6px 0" }, result.reason),
    ...result.citations.map((citation) => h("blockquote", { class: "small" }, h("strong", {}, `${citation.role} · ${citation.documentName} · ${citation.page}: `), citation.excerpt)),
  );
}

$("load-demo").addEventListener("click", async () => {
  const demo = await engine.getDemoWorkspace({ pdfWorkerSrc });
  state.documents = demo.documents;
  state.authority = demo.authoritativeDocumentId;
  state.sampleQuestions = demo.sampleQuestions;
  ($("asof") as HTMLInputElement).value = engine.DEMO_AS_OF;
  ($("question") as HTMLInputElement).value = demo.suggestedQuestion;
  state.result = null;
  renderDocuments();
  draftFacts();
  renderSamples();
  await runScan(false);
});
$("files").addEventListener("change", async (event) => {
  const files = (event.target as HTMLInputElement).files;
  if (!files?.length) return;
  state.documents = [...state.documents, ...(await engine.ingest(files, { pdfWorkerSrc }))];
  state.authority ||= state.documents.find((doc) => doc.ingestion.status === "ok")?.id ?? "";
  renderDocuments();
  if (!state.facts.length) draftFacts();
  await runScan(false);
});
$("authority").addEventListener("change", (event) => {
  state.authority = (event.target as HTMLSelectElement).value;
  draftFacts();
  void runScan(false);
});
$("asof").addEventListener("change", () => void runScan());
$("show-verified").addEventListener("change", renderFindings);
$("ask").addEventListener("click", () => void ask());
$("question").addEventListener("keydown", (event) => { if ((event as KeyboardEvent).key === "Enter") void ask(); });
