const dialog = document.querySelector("#studio"),
  view = dialog.querySelector("#studio-view"),
  errorBox = dialog.querySelector("#studio-error");
let engine,
  documents = [],
  facts = [],
  source = "",
  result,
  verification,
  question = "",
  busy = false,
  selected,
  reviewLog = [];
const originals = new Map(),
  pdfCache = new Map();
const value = (x) =>
  typeof x === "string"
    ? x
    : (x?.text ?? x?.excerpt ?? x?.value ?? JSON.stringify(x));
const pages = (d) => (Array.isArray(d?.pages) ? d.pages : []);
const pageText = (p) =>
  typeof p === "string" ? p : (p?.text ?? p?.content ?? "");
const content = (d) =>
  pages(d).map(pageText).join("\n") || d?.text || d?.content || "";
function element(tag, text = "", parent = view, cls = "") {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  parent.append(e);
  return e;
}
function state(mode, message) {
  dialog.dataset.state = mode;
  dialog.querySelector("#guide").textContent = message;
}
function clear() {
  view.replaceChildren();
  errorBox.textContent = "";
}
function button(label, action, parent = view, primary = false) {
  const b = element("button", label, parent, primary ? "btn btn-primary" : "");
  b.type = "button";
  b.onclick = () => run(action);
  return b;
}
async function run(action) {
  if (busy) return;
  busy = true;
  view.inert = true;
  errorBox.textContent = "";
  try {
    await action();
  } catch (e) {
    errorBox.textContent = e.message || String(e);
    state("idle", "Review the message and retry.");
  } finally {
    busy = false;
    view.inert = false;
  }
}
async function api() {
  if (!engine) {
    const imported = await import("preflight-engine");
    engine = imported.default ?? imported;
  }
  return engine;
}
function reset() {
  documents = [];
  facts = [];
  source = "";
  question = "";
  result = verification = undefined;
  reviewLog = [];
  originals.clear();
  for (const doc of pdfCache.values()) doc.destroy();
  pdfCache.clear();
}
function actions() {
  return element("div", "", view, "studio-actions");
}
function setup() {
  clear();
  state("idle", "Choose documents to compare.");
  element("h3", "Start a review");
  const drop = element(
      "label",
      "Drop PDF, HTML or plain-text files here",
      view,
      "drop",
    ),
    input = element("input", "", drop);
  input.type = "file";
  input.multiple = true;
  input.accept = ".pdf,.html,.htm,.txt,text/plain,text/html,application/pdf";
  input.onchange = () => run(() => receive([...input.files]));
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add("over");
  };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    run(() => receive([...e.dataTransfer.files]));
  };
  button("Open fictional sample workspace", sample);
}
async function sample() {
  state("receive", "Opening the sample documents…");
  const data = await (await api()).getDemoWorkspace();
  reset();
  documents = data.documents;
  facts = data.approvedFacts;
  question = data.suggestedQuestion || "";
  source = facts[0]?.documentId ?? facts[0]?.sourceDocumentId ?? "";
  onboard();
}
async function receive(files) {
  if (!files.length) return;
  state("receive", "Extracting documents…");
  const engine = await api(),
    accepted = [],
    failures = [];
  for (const file of files) {
    try {
      if (!/\.(pdf|html?|txt)$/i.test(file.name))
        throw Error("Unsupported file type");
      const docs = await engine.ingest([file]);
      if (!docs.length) throw Error("No document extracted");
      for (const d of docs) {
        if (!documents.some((x) => x.id === d.id)) {
          documents.push(d);
          originals.set(d.id, file);
          accepted.push(d);
        }
      }
    } catch (e) {
      failures.push(file.name + " — " + e.message);
    }
  }
  if (documents.length) onboard();
  else setup();
  errorBox.textContent = failures.join("\n");
  if (documents.length && !accepted.length)
    state("idle", "Review ingestion errors or choose another document.");
  if (accepted.length)
    state("idle", "Documents received. Choose the authoritative source.");
}
function preview(d, excerpt = "", page = 1) {
  if (!d) return;
  const host = element("div", "", view, "studio-preview");
  host.tabIndex = 0;
  host.setAttribute("aria-label", "Document preview");
  const text = content(d);
  const i = excerpt ? text.indexOf(excerpt) : -1;
  if (i >= 0) {
    host.append(text.slice(0, i));
    element("mark", excerpt, host);
    host.append(text.slice(i + excerpt.length));
    host.scrollTop = host.querySelector("mark").offsetTop - host.offsetTop - 20;
  } else host.textContent = text || "No text preview available.";
  const file = originals.get(d.id);
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    const original = element("details");
    element("summary", "Original uploaded file", original);
    original.ontoggle = async () => {
      if (!original.open || original.childElementCount > 1) return;
      const body = element("pre", "", original, "studio-preview");
      try { body.textContent = await file.text(); }
      catch (error) { body.textContent = error.message; }
    };
    return;
  }
  (async () => {
    const url = "/vendor/build/pdf.mjs",
      pdfjs = await import(url);
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/build/pdf.worker.mjs";
    let pdf = pdfCache.get(d.id);
    if (!pdf) {
      pdf = await pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        cMapUrl: "/vendor/cmaps/",
        cMapPacked: true,
        standardFontDataUrl: "/vendor/standard_fonts/",
        wasmUrl: "/vendor/wasm/",
        isEvalSupported: false,
      }).promise;
      pdfCache.set(d.id, pdf);
    }
    if (!host.isConnected) return;
    const pageNo = Math.min(pdf.numPages, Math.max(1, Number(page) || 1));
    const p = await pdf.getPage(pageNo),
      vp = p.getViewport({ scale: 1.25 });
    const sheet = document.createElement("canvas");
    sheet.width = vp.width;
    sheet.height = vp.height;
    await p.render({ canvas: sheet, viewport: vp }).promise;
    const label = document.createElement("p");
    label.textContent = "Original PDF · page " + pageNo + " of " + pdf.numPages;
    host.prepend(label, sheet);
  })().catch((e) =>
    element("p", "PDF preview unavailable · " + e.message, host),
  );
}
function onboard() {
  result = verification = undefined;
  clear();
  state("idle", "Review the source and its approved facts before scanning.");
  element("h3", "Select approved source");
  const label = element("label", "Authoritative document"),
    select = element("select", "", label);
  element("option", "Choose a document", select).value = "";
  for (const d of documents) {
    const n = pages(d).length;
    const opt = element(
      "option",
      d.name + (n ? " · " + n + " page" + (n === 1 ? "" : "s") : ""),
      select,
    );
    opt.value = d.id;
  }
  select.value = source;
  select.onchange = () => {
    source = select.value;
    facts = [];
    onboard();
  };
  const d = documents.find((d) => d.id === source);
  if (d) {
    preview(d);
    element("h3", "Approved facts");
    if (!facts.length)
      element("p", "Select an exact passage from the extracted source.");
    const choices = content(d)
      .split(/(?<=[.!?])\s+|\n+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const fact of facts) element("blockquote", value(fact));
    const label = element("label", "Source passage"),
      pick = element("select", "", label);
    for (const text of choices) element("option", text, pick);
    button("Approve passage", async () => {
      const text = pick.value;
      if (!text || facts.some((f) => value(f) === text)) return;
      // The source ID and exact excerpt identify manually approved evidence. Never assign finding IDs here.
      facts.push({ documentId: d.id, excerpt: text, text });
      onboard();
    });
    if (facts.length) button("Scan documents", scan, view, true);
  }
  element("h3", "Document previews");
  button("Add documents", setup);
  for (const doc of documents) {
    const detail = element("details");
    element("summary", doc.name, detail);
    element(
      "pre",
      content(doc) || "No extracted text",
      detail,
      "studio-preview",
    );
  }
  button("Choose another workspace", () => {
    reset();
    setup();
  });
}
async function scan() {
  state("inspect", "Comparing approved claims…");
  verification = undefined;
  result = undefined;
  const data = await (
    await api()
  ).scan({ documents, approvedFacts: facts }, (event) =>
    state(
      "inspect",
      typeof event === "string"
        ? event
        : event.message || event.stage || "Processing evidence…",
    ),
  );
  if (!Array.isArray(data?.findings))
    throw Error("The engine returned an incomplete scan.");
  result = data;
  selected = null;
  results();
}
let factIndex = 0;
function results() {
  clear();
  const findings = result.findings,
    issues = findings.filter((f) =>
      ["conflict", "outdated"].includes(f.status),
    );
  state(
    issues.length ? "conflict" : "idle",
    issues.length
      ? issues.length + " findings need review."
      : "Scan complete. Inspect the evidence or verify an answer.",
  );
  element("h3", "Content impact map");
  let activeFact = facts[0];
  if (facts.length > 1) {
    const label = element("label", "Inspect approved fact");
    const choice = element("select", "", label);
    facts.forEach((fact, index) => {element("option", value(fact), choice).value = index;});
    choice.value = String(Math.min(factIndex, facts.length - 1));
    activeFact = facts[Number(choice.value)];
    choice.onchange = () => {factIndex = Number(choice.value);selected = null;results();};
  }
  if (activeFact) element("div", value(activeFact), view, "impact-root");
  const associated = facts.length <= 1 ? findings : findings.filter(f =>
    (activeFact.id && f.factId === activeFact.id) || f.approvedExcerpt === value(activeFact));
  const branches = element("div", "", view, "impact-branches");
  for (const d of documents) {
    const list = associated.filter((f) => f.documentId === d.id),
      statuses = result.documentStatuses;
    const entry = Array.isArray(statuses)
      ? statuses.find((s) => s.documentId === d.id)
      : statuses?.[d.id];
    if (facts.length > 1 && !list.length && d.id !== source) continue;
    const status = (facts.length > 1 ? list[0]?.status : undefined) ??
      entry?.status ??
      (typeof entry === "string" ? entry : list[0]?.status) ??
      "No status supplied";
    const b = button(
      d.name,
      () => {
        selected = d.id;
        results();
      },
      branches,
    );
    element("small", status.replaceAll("_", " "), b).dataset.status = status;
    b.setAttribute("aria-pressed", String(selected === d.id));
  }
  if (selected) {
    const d = documents.find((d) => d.id === selected);
    element("h3", d.name);
    state("evidence", "Inspect the source and approved excerpts.");
    const list = associated.filter((f) => f.documentId === selected);
    if (!list.length) {
      element("p", "No finding supplied for this document.");
      preview(d);
    }
    for (const f of list) {
      element(
        "small",
        f.status.replaceAll("_", " ") +
          (f.page != null ? " · Page " + f.page : ""),
      );
      preview(d, f.excerpt, f.page);
      element("small", "Source evidence");
      element("blockquote", f.excerpt || "No excerpt supplied");
      element("small", "Approved source excerpt");
      element("blockquote", f.approvedExcerpt || "No excerpt supplied");
      element("p", f.reason);
      if (f.proposedCorrection && ["conflict", "outdated"].includes(f.status)) {
        element("del", f.excerpt);
        const proposed = element("ins", f.proposedCorrection);
        const l = element("label", "Replacement text"),
          edit = element("textarea", "", l);
        edit.value = f.proposedCorrection;
        edit.oninput = () => {
          proposed.textContent = edit.value;
          state("approval", "Review the replacement before approving.");
        };
        const row = actions();
        button(
          "Approve and re-scan",
          async () => {
            if (!edit.value.trim()) throw Error("Enter replacement text.");
            const docs = await engine.applyFix({
              documents,
              finding: f,
              replacementText: edit.value,
            });
            documents = docs;
            reviewLog.push({
              finding: f,
              replacement: edit.value,
              decision: "approved",
            });
            clear();
            button("Retry scan", scan);
            await scan();
          },
          row,
          true,
        );
        const rejected = reviewLog.some(
          (r) => r.finding.id === f.id && r.decision === "rejected",
        );
        button(
          rejected ? "Rejected" : "Reject proposal",
          () => {
            reviewLog.push({ finding: f, decision: "rejected" });
            results();
          },
          row,
        ).disabled = rejected;
      }
    }
  }
  const label = element("label", "Verify an answer"),
    q = element("input", "", label);
  q.placeholder = "Ask about an approved fact";
  q.value = question;
  q.oninput = () => {
    question = q.value;
    verification = undefined;
    answer.replaceChildren();
  };
  const answer = element("section");
  button(
    "Verify answer",
    async () => {
      if (!question.trim()) throw Error("Enter a question.");
      verification = await engine.verifyAnswer({
        question,
        documents,
        approvedFacts: facts,
      });
      results();
    },
    view,
    true,
  );
  if (verification) {
    state(
      verification.status,
      "Answer verification · " + verification.status.replaceAll("_", " "),
    );
    element("h3", verification.status.replaceAll("_", " "), answer);
    element("p", verification.answer || verification.reason, answer);
    if (verification.answer && verification.reason)
      element("p", verification.reason, answer);
    for (const c of verification.citations ?? []) {
      const doc = documents.find((d) => d.id === c.documentId);
      element(
        "blockquote",
        [
          doc?.name,
          c.page != null ? "Page " + c.page : "",
          value(c.excerpt ?? c),
        ]
          .filter(Boolean)
          .join(" · "),
        answer,
      );
    }
  }
  const row = actions();
  button(
    "Export report",
    () =>
      download(
        "preflight-report.json",
        JSON.stringify(
          { facts, result, reviewLog, question, verification },
          null,
          2,
        ),
        "application/json",
      ),
    row,
  );
  for (const d of documents.filter((d) =>
    reviewLog.some(
      (r) => r.decision === "approved" && r.finding.documentId === d.id,
    ),
  )) {
    button(
      (/pdf/i.test(d.type + " " + d.name) ? "Download PDF review patch · " : "Download revision · ") + d.name,
      async () => {
        if (/pdf/i.test(d.type + " " + d.name)) {
          download(
            d.name + ".review-patch.json",
            JSON.stringify(
              reviewLog.filter(
                (r) =>
                  r.finding.documentId === d.id && r.decision === "approved",
              ),
              null,
              2,
            ),
            "application/json",
          );
          return;
        }
        const html = /html/i.test(d.type + " " + d.name);
        const text = content(d);
        download(
          d.name + (html ? ".revision.html" : ".revision.txt"),
          html
            ? '<!doctype html><meta charset="utf-8"><pre>' +
                text.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
                "</pre>"
            : text,
          html ? "text/html" : "text/plain",
        );
      },
      row,
    );
  }
  button(
    "Review approved source",
    () => {
      verification = undefined;
      onboard();
    },
    row,
  );
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
document.addEventListener(
  "click",
  (e) => {
    const link = e.target.closest("[data-workspace]");
    if (!link) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dialog.showModal();
    if (result) results();
    else if (documents.length) onboard();
    else {
      setup();
      if (link.dataset.workspace === "sample") run(sample);
    }
  },
  true,
);
dialog.querySelector("#close-studio").onclick = () => dialog.close();
dialog.addEventListener("pointermove", (e) => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    dialog.style.setProperty(
      "--tilt",
      (e.clientX / innerWidth - 0.5) * 16 + "deg",
    );
});
