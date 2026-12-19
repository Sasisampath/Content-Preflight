import { createBrand } from "./brand.js";
import { auth, authHeaders, ready as authReady, scopeKey, scopedStorage, signOut, toLogin } from "./auth-client.js";
await authReady;
// A deployment that needs an account sends a visitor without one to sign in; nothing below runs for them.
if (auth.required && !auth.user) { if (!auth.problem) toLogin(); await new Promise(() => {}); }
const dialog = document.querySelector("#studio"),
  view = dialog.querySelector("#studio-view"),
  errorBox = dialog.querySelector("#studio-error");
let asOf, changed = [], engine, mode = "",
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
// Optional model help, offered only when the local server reports a configured provider.
// Gemini reads images and scans. OpenAI reviews wording and explains. The engine alone
// decides what is verified, and nothing a model returns changes a finding.
let caps, opinion = null, draft = null, suggestion = null, modelProblem = "";
// One review holds text documents (checked by the engine) and images (seen by Gemini).
let images = [], visualReference = "", checks = { meaning: null, visual: null }, scanToken = 0, pending = false, screen = "", pip3d = null, recheck = null;
// The redesigned shell: the sprite Pip, the screen in view, the audit's name, and how far a first run has got.
let pip = null, pipKit = null, extras = [], workspaceName = "", phase = "", lastSig = "", lastSettle = "", obPip = null;
const pasted = { reference: 0, content: 0 };
let brandDirty = false, brandBefore = null, findingsFilter = "all";
const decks = new Map(), // document id → what was and was not taken from a .pptx
  references = new Set(), // document ids added as approved references
  reviewed = new Map(), // AI finding → the reviewer's decision
  rewrites = new Map(); // AI finding → OpenAI's suggested wording
// True when the local server is running, so the full product (models, readiness, images) is available.
const full = () => Boolean(caps && "gemini" in caps);
// A deck or an image is held as a text document; show it under the name of the file the user added.
const shown = (d) => String(d?.name ?? "").replace(/ \((?:slide text|Gemini reading)\)\.txt$/, "");
const online = new Map(); // claim → what public sources say about it
// Who really answered a "seeing" request. When Gemini is down OpenAI stands in, and every label says so.
const by = (reply) => (reply.fallbackFor ? "OpenAI (" + reply.model + ") standing in, because Gemini did not answer" : "Gemini (" + reply.model + ")");
let reopened = null; // what changed in the approved information, and how many reviewer decisions it reopened
// Approved information changed: earlier reviewer decisions were made against something that is no
// longer the reference, so they are withdrawn and everything is checked again.
function approvedChanged(what) {
  reopened = { what, decisions: (reopened?.decisions ?? 0) + reviewed.size };
  reviewed.clear(); rewrites.clear(); recheck = null;
}
const otherReferences = () => documents.filter((d) => references.has(d.id) && d.id !== source);
function singleSourceNotice(parent = view) {
  const others = otherReferences();
  if (!full() || !others.length || !source) return;
  const box = element("p", "", parent, "studio-warning");
  element("b", "Only one approved text source is used per review. ", box);
  box.append("Using " + shown(documents.find((d) => d.id === source)) + ". " + others.map(shown).join(", ") + (others.length === 1 ? " was" : " were") + " added as a reference too, but " + (others.length === 1 ? "is" : "are") + " checked as content against it: " + (others.length === 1 ? "its facts are" : "their facts are") + " not used as approved. Change the source under “Authoritative document”, or run a second review.");
}
const readings = new Map(), // document id → what Gemini read from the original file
  notes = new Map(); // finding id → OpenAI's explanation of that finding
const has = (provider) => Boolean(caps?.[provider]?.available);
const isImage = (file) => /^image\/(png|jpe?g|webp|heic|heif)$/.test(file.type) || /\.(png|jpe?g|webp|heic|heif)$/i.test(file.name);
const seconds = (ms) => (ms / 1000).toFixed(1) + " s";
async function capabilities() {
  if (caps) return caps;
  try {
    const response = await fetch("api/capabilities");
    caps = response.ok && (response.headers.get("content-type") || "").includes("json") ? await response.json() : {};
  } catch { caps = {}; }
  return caps;
}
async function model(name, payload) {
  // The server bounds each provider call; this is the outer limit, so a stuck request can never hold the app.
  const response = await fetch("api/" + name, { method: "POST", headers: { "content-type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(170000) }).catch((error) => { throw Error(error.name === "TimeoutError" ? "the request took too long and was stopped" : "the local server could not be reached"); });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth.required) { toLogin("expired"); throw Error(data.error || "Your session has ended. Please sign in again."); }
  if (response.status === 413) throw Error(data.error || "This upload is too large for the server. Use a smaller file.");
  if (response.status === 429) throw Error(data.error || "Too many requests. Please wait a moment and try again.");
  if (!response.ok) throw Error(data.error || "The model request failed (" + response.status + ").");
  return data;
}
// A hosted server accepts only a few megabytes per request, and a request can carry two images. A larger image is
// scaled down here, in the browser, before it is added; the file on your disk is never changed.
async function fitImage(file) {
  const max = Math.min((caps?.limits?.body || 30 * 1048576) * 0.3, 8 * 1048576);
  if (file.size <= max) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error(file.name + " is larger than this server accepts and could not be reduced. Use a smaller image.");
  let scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  for (const [type, quality] of [["image/png"], ["image/jpeg", 0.9], ["image/jpeg", 0.8], ["image/jpeg", 0.7]]) {
    for (let step = 0; step < 3; step++, scale *= 0.75) {
      const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      if (blob && blob.size <= max) return new File([blob], file.name.replace(/\.[^.]+$/, "") + (type === "image/png" ? ".png" : ".jpg"), { type });
    }
    scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  }
  throw Error(file.name + " is too large for this server even after reducing it. Use a smaller image.");
}
async function base64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
// Who does what. Shown only when the local server is running, so the page never claims a model it cannot call.
function roles() {
  if (!caps || !("gemini" in caps)) return;
  const strip = element("div", "", view, "studio-roles");
  strip.setAttribute("aria-label", "Who does what");
  const chip = (cls, name, job, detail, on) => {
    const item = element("span", "", strip, "role " + cls);
    item.dataset.on = String(on);
    element("b", name, item);
    element("span", job, item);
    const small = element("small", detail, item);
    if (!on) small.title = "";
  };
  // Plain wording here; model names and configuration details are kept out of the main screen.
  const status = (provider) => (has(provider) ? "Ready" : "Unavailable right now");
  chip("role-gemini", "Gemini", "sees: reads and compares images", status("gemini"), has("gemini"));
  chip("role-engine", "Preflight engine", "verifies facts by fixed rules", "Runs in your browser", true);
  chip("role-openai", "OpenAI", "judges meaning, for a person to review", status("openai"), has("openai"));
}
const factList = () => facts.filter((f) => f.evidence?.excerpt).map((f) => ({ id: f.id, subject: f.subject, description: factLabel(f), evidence: f.evidence.excerpt }));
// Send one image or scanned PDF to Gemini and hand its transcription to the engine as a document.
async function readWithGemini(file) {
  const reading = await model("read", { mimeType: file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "image/" + file.name.split(".").pop().toLowerCase().replace("jpg", "jpeg")), dataBase64: await base64(file) });
  if (!reading.legible || !reading.text.trim()) throw Error("Gemini could not read it reliably" + (reading.notes ? " (" + reading.notes + ")" : "") + ". Nothing was added, and nothing was guessed.");
  const docs = await engine.ingest([new File([reading.text], file.name + " (Gemini reading).txt", { type: "text/plain" })]);
  if (!docs.length) throw Error("No text could be taken from Gemini's reading.");
  readings.set(docs[0].id, reading);
  return docs[0];
}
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
// Pip mirrors the workspace. Every pose below is set by a real event: a file arriving, a request in
// flight, an engine result, a reviewer's decision. Pip is sprite art (Page Mascot's "cube"), not 3D.
const PIP_STATE = { idle: "idle", receive: "scanning", reading: "inspecting", inspect: "scanning", reviewing: "thinking", evidence: "evidence", conflict: "surprised", outdated: "surprised", approval: "awaiting", verified: "celebrate", insufficient_evidence: "uncertain", historical: "idle" };
// Where a pose settles once its one-off reaction has played, so a redraw never replays a gasp or a cheer.
const REST = { surprised: "concerned", celebrate: "idle", uncertain: "idle", error: "concerned", positive: "idle", ack: "idle", welcome: "idle" };
// The earlier 3D mascot is kept for rollback: open the page with ?pip=3d to use it.
const LEGACY = { idle: "idle", welcome: "tracking", curious: "curious", ack: "curious", scanning: "scanning", inspecting: "scanning", thinking: "inspecting", evidence: "inspecting", surprised: "contradiction", concerned: "contradiction", awaiting: "awaiting", positive: "corrected", celebrate: "verified", uncertain: "insufficient", error: "insufficient" };
function pose(name, target = null) {
  pip?.setState(name, { target });
  obPip?.setState(name, { target });
  pip3d?.setState(LEGACY[name] ?? "idle");
}
const settlePose = () => { const name = PIP_STATE[dialog.dataset.state] ?? "idle"; pose(REST[name] ?? name); };
function state(mode, message, reaction) {
  dialog.dataset.state = mode;
  dialog.querySelector("#guide").textContent = message;
  const name = reaction ?? PIP_STATE[mode] ?? "idle", sig = mode + "|" + message + "|" + name;
  // Looking at evidence means looking toward it on the page.
  const target = mode === "evidence" ? view.querySelector(".studio-online, .studio-note, .studio-preview, .brand-main") : null;
  pose(sig === lastSig ? REST[name] ?? name : name, target);
  lastSig = sig;
}
// A correction really removed a finding: a small nod, never the full celebration.
function celebrate() {
  pose("positive");
  setTimeout(settlePose, 1300);
}
function show(name, title) {
  screen = name;
  dialog.dataset.screen = name;
  dialog.querySelector("#guide-title").textContent = title;
  syncNav();
}
function syncNav() {
  const current = { setup: "audit", welcome: "audit", brand: "brand", onboard: "sources", results: "findings", analysis: "findings" }[screen];
  const any = Boolean(documents.length || images.length);
  for (const item of dialog.querySelectorAll("[data-nav]")) {
    const key = item.dataset.nav;
    if (key === current) item.setAttribute("aria-current", "page"); else item.removeAttribute("aria-current");
    item.hidden = key === "brand" && !full();
    item.disabled = key === "sources" ? !any : key === "findings" || key === "ask" ? !result : false;
  }
  let open = 0;
  if (result) open = full() ? openItems(result.findings).open : result.findings.filter((f) => ["conflict", "outdated"].includes(f.status)).length;
  dialog.querySelector("#nav-count").textContent = result && open ? String(open) : "";
  dialog.querySelector("#studio-title").textContent = workspaceName.trim() || "Review workspace";
}
async function mountOriginalPip() {
  dialog.dataset.pip = "fallback";
  try {
    const probe = document.createElement("canvas"), gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    const { mountPip } = await import("./pip/pip-mascot.js");
    const stage = document.createElement("span");
    stage.className = "pip-stage";
    dialog.querySelector(".pip").before(stage);
    pip3d = mountPip(stage, { state: "tracking" });
    dialog.dataset.pip = "original";
  } catch { pip3d = null; }
}
async function mountPip() {
  if (dialog.dataset.pip) return;
  if (new URLSearchParams(location.search).get("pip") === "3d") return mountOriginalPip();
  dialog.dataset.pip = "fallback"; // a still pink tile stays unless the artwork really loads
  try {
    pipKit = await import("./pip/pip-sprite.js");
    await Promise.all(Object.values(pipKit.SHEETS).map((url) => new Promise((resolve, reject) => { const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = url; })));
    const stage = document.createElement("span");
    stage.className = "pip-stage";
    dialog.querySelector(".pip").before(stage);
    pip = pipKit.mountPip(stage, { state: "welcome" });
    dialog.dataset.pip = "sprite";
    dialog.dataset.pipCharacter = "cube";
  } catch { pip = pipKit = null; }
}
// A second, smaller Pip for a particular spot (the introduction, the Ask Pip avatar). Removed with the screen.
function extraPip(parent, cls, options = {}) {
  const stage = element("span", "", parent, cls);
  if (!pipKit) return null;
  const actor = pipKit.mountPip(stage, options);
  extras.push(actor);
  return actor;
}
function clear() {
  for (const actor of extras) actor.destroy();
  extras = []; obPip = null;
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
    state("idle", "Review the message and retry.", "error");
  } finally {
    busy = false;
    view.inert = false;
    if (pending) { pending = false; redraw(); }
  }
}
async function api() {
  if (!engine) {
    const imported = await import("./engine/preflight-engine.js");
    engine = imported.default ?? imported;
  }
  return engine;
}
function reset() {
  asOf = undefined; changed = []; factIndex = 0; selected = null; mode = "";
  documents = [];
  facts = [];
  source = "";
  question = "";
  result = verification = undefined;
  reviewLog = [];
  opinion = draft = suggestion = recheck = null; modelProblem = "";
  images = []; visualReference = ""; checks = { meaning: null, visual: null }; scanToken++; pending = false;
  delete dialog.dataset.celebrated;
  reopened = null; phase = ""; lastSettle = ""; pasted.reference = pasted.content = 0;
  online.clear(); readings.clear(); notes.clear(); decks.clear(); references.clear(); reviewed.clear(); rewrites.clear();
  originals.clear(); brand.clear(); brandDirty = false; brandBefore = null; findingsFilter = "all";
  for (const task of pdfCache.values()) void task.destroy();
  pdfCache.clear();
}
function actions() {
  return element("div", "", view, "studio-actions");
}
const TYPES = ".pdf,.pptx,.html,.htm,.txt,text/plain,text/html,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation";
const IMAGE_TYPES = ",.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
const isDeck = (file) => /\.pptx$/i.test(file.name);
function describe(d) {
  const n = pages(d).length, deck = decks.get(d.id);
  if (deck) return "Slides · " + deck.slides + (deck.slides === 1 ? " slide" : " slides") + ", text only";
  if (readings.has(d.id)) return "Image · read by " + (readings.get(d.id).fallbackFor ? "OpenAI (fallback)" : "Gemini");
  return (d.type === "pdf" ? "PDF · " + n + (n === 1 ? " page" : " pages") : (d.type === "html" ? "Web page · " : "Text · ") + n + (n === 1 ? " section" : " sections")) + (["ok", "partial"].includes(d.ingestion.status) ? "" : " · " + d.ingestion.status.replaceAll("_", " "));
}
const ICON_UPLOAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19h14"/></svg>';
const kinds = () => "PDF, PowerPoint, HTML, plain text" + (has("gemini") ? ", PNG, JPEG, WebP" : "");
const hasContent = () => documents.some((d) => d.id !== source && !references.has(d.id) && !readings.has(d.id)) || images.some((i) => i.role === "content");
// One drop zone. `after` is given when the zone sits inside the introduction, which redraws only its own lists.
function dropZone(parent, role, text, hint, after) {
  const drop = element("label", "", parent, role === "reference" ? "drop drop-ref" : "drop");
  drop.insertAdjacentHTML("beforeend", ICON_UPLOAD);
  element("span", text, drop);
  element("span", "Drop files here, or click to browse", drop, "drop-cta");
  if (hint) element("small", hint, drop);
  const input = element("input", "", drop);
  input.type = "file";
  input.multiple = true;
  input.accept = TYPES + (has("gemini") ? IMAGE_TYPES : "");
  const take = (files) => run(async () => { try { await receive(files, role, !after); } finally { after?.(); } });
  input.onchange = () => take([...input.files]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); pose("curious", drop); };
  drop.ondragleave = () => { drop.classList.remove("over"); settlePose(); };
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); take([...e.dataTransfer.files]); };
  return drop;
}
// Pasted text becomes a plain-text file and takes exactly the path an uploaded file takes.
function pasteBox(parent, role, after) {
  const box = element("details", "", parent, "paste");
  element("summary", role === "reference" ? "Paste approved text" : "Paste text to check", box);
  const body = element("div", "", box, "paste-body"), label = element("label", role === "reference" ? "Approved text" : "Text to check", body), area = element("textarea", "", label);
  area.placeholder = role === "reference" ? "Paste the wording that is correct: a fact sheet, a policy, a brief." : "Paste the draft, post or page you want checked.";
  area.onfocus = () => pose("curious", area);
  area.onblur = settlePose;
  button(role === "reference" ? "Add as approved reference" : "Add as content", async () => {
    const text = area.value.trim();
    if (!text) throw Error("Paste some text first.");
    pasted[role]++;
    const name = (role === "reference" ? "Pasted approved text" : "Pasted content") + (pasted[role] > 1 ? " " + pasted[role] : "") + ".txt";
    try { await receive([new File([text + "\n"], name, { type: "text/plain" })], role, !after); } finally { after?.(); }
  }, body);
}
function removeDoc(id) {
  documents = documents.filter((d) => d.id !== id);
  references.delete(id); originals.delete(id); decks.delete(id); readings.delete(id);
  if (source === id) {
    const next = documents.find((d) => references.has(d.id) && ["ok", "partial"].includes(d.ingestion.status));
    source = next?.id ?? "";
    facts = next ? engine.extractApprovedFacts(next, { asOf }) : [];
    approvedChanged("the approved source");
  }
  result = verification = undefined;
}
function removeImage(id) {
  const image = images.find((i) => i.id === id);
  if (image?.docId) removeDoc(image.docId);
  images = images.filter((i) => i.id !== id);
  if (visualReference === id) { visualReference = images.find((i) => i.role === "reference")?.id ?? ""; approvedChanged("the approved visual reference"); }
  result = verification = undefined;
}
// What has been added on one side, with a real thumbnail where the file has one.
function fileList(parent, role, after, removable = true) {
  const list = element("ul", "", parent, "files");
  list.setAttribute("aria-label", role === "reference" ? "Approved references added" : "Content added");
  const row = (name, detail, tag, plain, thumb, remove) => {
    const item = element("li", "", list, "file"), slot = element("span", "", item, "thumb"), text = element("span", "", item, "name");
    thumb(slot);
    element("b", name, text);
    const line = element("small", "", text);
    if (tag) element("span", tag, line, plain ? "tag plain" : "tag");
    line.append(detail);
    if (removable) { const b = button("Remove", () => { remove(); (after ?? setup)(); }, item); b.setAttribute("aria-label", "Remove " + name); }
  };
  for (const d of documents.filter((d) => !readings.has(d.id) && (role === "reference" ? references.has(d.id) || d.id === source : !references.has(d.id) && d.id !== source))) {
    const isSource = d.id === source;
    row(shown(d), describe(d), role !== "reference" ? "" : isSource ? "Authoritative" : "Checked as content", !isSource, (slot) => {
      slot.textContent = decks.has(d.id) ? "PPTX" : d.type === "pdf" ? "PDF" : d.type === "html" ? "HTML" : "TXT";
      if (d.type === "pdf" && originals.has(d.id) && ["ok", "partial", "ocr_required"].includes(d.ingestion.status)) pdfPage(d, 1, 0.3).then(({ sheet }) => { if (slot.isConnected) slot.replaceChildren(sheet); }).catch(() => {});
    }, () => removeDoc(d.id));
  }
  for (const image of images.filter((i) => i.role === role)) {
    row(image.file.name, "Image", role === "reference" ? (image.id === visualReference ? "Approved look" : "Not used") : "", image.id !== visualReference, (slot) => {
      const picture = element("img", "", slot);
      picture.alt = "";
      picture.src = URL.createObjectURL(image.file);
      picture.onload = () => URL.revokeObjectURL(picture.src);
    }, () => removeImage(image.id));
  }
  return list;
}
function intakeColumn(parent, role, after) {
  const col = element("section", "", parent, "intake-col");
  col.dataset.role = role;
  const head = element("div", "", col, "intake-head");
  element("span", role === "reference" ? "1" : "2", head, "step").setAttribute("aria-hidden", "true");
  element("h4", role === "reference" ? "Approved reference" : "Content to verify", head);
  element("p", role === "reference" ? "What is correct. Pip checks everything against this." : "Drafts, decks, pages, posters and images to check.", head);
  dropZone(col, role, role === "reference" ? "Add approved files" : "Add content files", kinds(), after);
  pasteBox(col, role, after);
  fileList(col, role, after);
  return col;
}
// The single primary action. It goes straight to the real checks when there is something to check them against.
async function runPreflight() {
  if (!hasContent()) throw Error("Add the content you want checked first.");
  const d = documents.find((x) => x.id === source);
  const ready = d ? facts.length || has("openai") || canCompare() : canCompare();
  if (!ready) {
    onboard(true);
    state("approval", d ? "This source states nothing the checks can use. Choose another approved source." : "Choose which document is the approved source, then run preflight.");
    return;
  }
  await scan();
}
function examples() {
  element("h3", full() ? "Or open an example" : "Or open a demonstration");
  const demos = element("div", "", view, "studio-demos");
  const card = (title, action, text, picture) => {
    const b = button("", action, demos), shot = element("span", "", b, "shot");
    shot.setAttribute("aria-hidden", "true");
    if (typeof picture === "string") shot.style.backgroundImage = "url(" + picture + ")";
    else picture?.(shot);
    b.append(title);
    element("small", text, b);
    return b;
  };
  // The first page of a real sample PDF, drawn from the file itself.
  const firstPage = (pick) => async (shot) => {
    try {
      const raw = pick(await api());
      const pdfjs = await import("./engine/preflight-pdf.js");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("./engine/pdf.worker.min.mjs", import.meta.url).href;
      const task = pdfjs.getDocument({ data: new Uint8Array(await new Blob([raw.data]).arrayBuffer()), isEvalSupported: false });
      const page = await (await task.promise).getPage(1), vp = page.getViewport({ scale: 0.6 }), sheet = document.createElement("canvas");
      sheet.width = vp.width; sheet.height = vp.height;
      await page.render({ canvas: sheet, viewport: vp }).promise;
      if (shot.isConnected) { shot.style.backgroundImage = "url(" + sheet.toDataURL("image/jpeg", 0.8) + ")"; shot.style.backgroundPosition = "top"; }
      void task.destroy();
    } catch { /* the card simply has no picture */ }
  };
  if (full()) {
    card("Partner Launch Pack", launchPack, "A policy and an approved banner as references; a slide deck and a new banner to check. Rules, meaning and visuals in one run.", "samples/visual/new-version.png");
    if (has("gemini")) card("Poster Photos", photos, "The four posters as pictures. Gemini reads them; the engine checks what it read against the brief.", "samples/poster-images/poster-b-street.png");
  }
  card("Enterprise Content Audit", sample, "Seven sales and support documents checked against an approved fact sheet, with a live price change.", firstPage((e) => e.getDemoFiles().find((f) => /\.pdf$/i.test(f.name))));
  card("Event Poster Challenge", posters, "Four event posters and one approved brief. Two posters give the wrong time.", firstPage((e) => e.getPosterFiles().find((f) => /\.pdf$/i.test(f.name))));
}
function setup() {
  show("setup", "What are we checking today?");
  clear();
  state("idle", full() ? "Add your content and the approved information Pip should check it against." : "Choose documents to compare.");
  roles();
  if (!full()) {
    // Without the local server there are no model checks: one zone, and the source is chosen on the next screen.
    element("h3", "Start a review");
    const drop = element("label", "Drop PDF, PowerPoint, HTML or plain-text files here", view, "drop"), input = element("input", "", drop);
    input.type = "file";
    input.multiple = true;
    input.accept = TYPES;
    input.onchange = () => run(() => receive([...input.files], "content"));
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); pose("curious", drop); };
    drop.ondragleave = () => { drop.classList.remove("over"); settlePose(); };
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); run(() => receive([...e.dataTransfer.files], "content")); };
    examples();
    return;
  }
  const intake = element("div", "", view, "intake");
  intakeColumn(intake, "reference");
  intakeColumn(intake, "content");
  singleSourceNotice();
  if (full()) brand.selector(element("div", "", view, "intake-brandbox"));
  const any = documents.length || images.length, foot = element("div", "", view, "intake-foot");
  const go = button("Run preflight", runPreflight, foot, true);
  go.disabled = !hasContent();
  if (!hasContent()) element("span", any ? "Add the content you want checked." : "Add an approved reference and the content to check.", foot, "hint");
  else if (!source && !visualReference) element("span", "No approved reference yet. You will be asked to choose one.", foot, "hint");
  if (any) {
    button("Review approved source", () => onboard(true), foot);
    button("Start again", () => { reset(); setup(); }, foot);
  }
  const naming = element("label", "Audit name (optional)", view, "intake-name"), name = element("input", "", naming);
  name.value = workspaceName;
  name.maxLength = 80;
  name.placeholder = "For example: Spring launch pack";
  name.oninput = () => { workspaceName = name.value; syncNav(); };
  name.onfocus = () => pose("curious", name);
  name.onblur = settlePose;
  examples();
}
// The introduction: a welcome and four short steps, built on Preline UI's Stepper plugin. It writes to the
// same workspace as the main screen, so nothing is uploaded twice. It can be left at any point.
const ONBOARDED = "preflight.onboarded";
const introSeen = () => { try { return localStorage.getItem(scopeKey(ONBOARDED)) === "1"; } catch { return true; } };
const introDone = () => { try { localStorage.setItem(scopeKey(ONBOARDED), "1"); } catch { /* private mode: it will simply show again */ } };
function welcome() {
  show("welcome", "");
  clear();
  state("idle", "Meet Pip, your content verification companion.");
  const ob = element("div", "", view, "ob"), hero = element("div", "", ob, "ob-welcome");
  const logo = element("img", "", hero, "logo");
  logo.src = "brand/preflight-logo.webp"; logo.alt = "preflight."; logo.width = 204; logo.height = 40;
  obPip = extraPip(hero, "ob-pip", { state: "welcome", size: "100%" });
  element("h3", "", hero).innerHTML = "Create freely. <em>Publish confidently.</em>";
  element("p", "Meet Pip, your content verification companion.", hero);
  const row = element("div", "", hero, "ob-actions");
  button("Get started", () => steps(ob), row, true);
  button("Try an example", () => { introDone(); setup(); view.querySelector(".studio-demos")?.scrollIntoView({ block: "center" }); }, row);
  button("Skip the introduction", () => { introDone(); setup(); }, hero).classList.add("btn-quiet");
}
async function steps(ob) {
  const { default: HSStepper } = await import(new URL("../vendor/preline/stepper.mjs", import.meta.url).href);
  for (const actor of extras) actor.destroy();
  extras = []; obPip = null;
  ob.replaceChildren();
  const root = element("div", "", ob, "ob-stepper");
  root.setAttribute("data-hs-stepper", "");
  const nav = element("ul", "", root, "ob-nav"), names = ["Context", "Approved information", "Content", "Run"];
  names.forEach((name, i) => {
    const item = element("li", "", nav);
    item.setAttribute("data-hs-stepper-nav-item", JSON.stringify({ index: i + 1, ...(i === 0 ? { isOptional: true } : {}) }));
    element("span", String(i + 1), item, "dot");
    element("span", name, item, "label");
  });
  const panels = element("div", "", root), panel = (i, title, text) => {
    const box = element("div", "", panels, "ob-panel");
    box.setAttribute("data-hs-stepper-content-item", JSON.stringify({ index: i }));
    if (i > 1) box.style.display = "none";
    const head = element("header", "", box), actor = extraPip(head, "ob-pip", { state: "idle", size: "100%", interactive: false }), words = element("div", "", head);
    element("h4", title, words);
    element("p", text, words);
    return { box, actor, body: element("div", "", box) };
  };
  const one = panel(1, "Name this audit", "Optional. The name appears at the top of the workspace and in the exported report. No account is needed.");
  const naming = element("label", "Audit name", one.body), name = element("input", "", naming);
  name.value = workspaceName; name.maxLength = 80; name.placeholder = "For example: Spring launch pack";
  name.oninput = () => { workspaceName = name.value; syncNav(); one.actor?.setState("curious", { target: name }); };
  name.onblur = () => one.actor?.setState("idle");
  const two = panel(2, "What is approved?", "The fact sheet, policy or brief that is correct, and an approved image if looks matter. One text source is authoritative per audit.");
  const three = panel(3, "What should Pip check?", "Drafts, decks, web pages, posters and images. They are kept apart from the approved reference.");
  const four = panel(4, "Ready to run", "This is what Pip will check, and against what.");
  const fill = () => {
    for (const [step, role] of [[two, "reference"], [three, "content"]]) {
      step.body.replaceChildren();
      step.body.style.cssText = "display:grid;gap:14px";
      dropZone(step.body, role, role === "reference" ? "Add approved files" : "Add content files", kinds(), fill);
      pasteBox(step.body, role, fill);
      fileList(step.body, role, fill);
      if (role === "reference") singleSourceNotice(step.body);
    }
    four.body.replaceChildren();
    four.body.style.cssText = "display:grid;gap:14px";
    const summary = element("div", "", four.body, "ob-summary");
    for (const role of ["reference", "content"]) {
      const side = element("div", "", summary);
      element("h5", role === "reference" ? "Approved reference" : "Content to verify", side);
      if (!fileList(side, role, fill, false).children.length) element("p", role === "reference" ? "None yet. Without one, nothing can be verified." : "None yet.", side, "studio-source");
    }
    if (documents.length || images.length) plan(four.body);
    finish.disabled = !hasContent();
  };
  const last = element("div", "", panels);
  last.setAttribute("data-hs-stepper-content-item", JSON.stringify({ isFinal: true }));
  last.style.display = "none";
  const row = element("div", "", root, "ob-actions");
  const back = element("button", "Back", row); back.type = "button"; back.setAttribute("data-hs-stepper-back-btn", "");
  const skip = element("button", "Skip", row); skip.type = "button"; skip.setAttribute("data-hs-stepper-skip-btn", ""); skip.style.display = "none";
  element("span", "", row, "spacer");
  const leave = button("Skip the introduction", () => { introDone(); setup(); }, row); leave.classList.add("btn-quiet");
  const next = element("button", "Continue", row, "btn btn-primary"); next.type = "button"; next.setAttribute("data-hs-stepper-next-btn", "");
  const finish = element("button", "Run preflight", row, "btn btn-primary"); finish.type = "button"; finish.setAttribute("data-hs-stepper-finish-btn", ""); finish.style.display = "none";
  fill();
  const stepper = new HSStepper(root);
  const stepped = () => setTimeout(() => {
    fill();
    const at = stepper.currentIndex ?? 1, actor = [one, two, three, four][at - 1]?.actor;
    state("idle", ["Give the audit a name, or skip this.", "Add what is approved.", "Add what you want checked.", hasContent() ? "Everything is here. Run preflight when you are ready." : "Add some content to check first."][at - 1] ?? "");
    actor?.setState(at === 4 && hasContent() ? "positive" : "welcome", { force: true });
    obPip = actor ?? null;
  }, 0);
  for (const control of [back, skip, next]) control.addEventListener("click", stepped);
  nav.addEventListener("click", stepped);
  finish.addEventListener("click", () => { introDone(); void run(runPreflight); });
  state("idle", "Give the audit a name, or skip this.");
  obPip = one.actor;
  one.actor?.setState("welcome", { force: true });
}
// Read the text of a .pptx in the browser: a zip of XML, opened with fflate. Slide order comes from
// the presentation itself. Pictures are counted, not read.
async function readDeck(file) {
  const { unzipSync, strFromU8 } = await import(new URL("../vendor/fflate/fflate.js", import.meta.url).href);
  let pictures = 0, entries;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (entry) => {
      if (/^ppt\/media\//.test(entry.name)) { pictures++; return false; }
      return /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/.test(entry.name);
    } });
  } catch { throw Error("this is not a readable .pptx presentation"); }
  const xml = (name) => (entries[name] ? new DOMParser().parseFromString(strFromU8(entries[name]), "application/xml") : null);
  let order = Object.keys(entries).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const deck = xml("ppt/presentation.xml"), links = xml("ppt/_rels/presentation.xml.rels");
  if (deck && links) {
    const target = new Map([...links.getElementsByTagName("Relationship")].map((r) => [r.getAttribute("Id"), "ppt/" + r.getAttribute("Target").replace(/^\/?(ppt\/)?/, "")]));
    const listed = [...deck.getElementsByTagName("p:sldId")].map((node) => target.get(node.getAttribute("r:id"))).filter((name) => entries[name]);
    if (listed.length) order = listed;
  }
  if (!order.length) throw Error("no slides were found in this .pptx");
  // A paragraph is a row of runs; a line break inside it (a:br) is a space, not nothing.
  const words = (paragraph) => [...paragraph.children].map((node) => (node.localName === "br" ? " " : [...node.getElementsByTagName("a:t")].map((run) => run.textContent).join(""))).join("").replace(/\s+/g, " ").trim();
  const slides = order.map((name) => [...xml(name).getElementsByTagName("a:p")].map(words).filter(Boolean));
  const text = slides.map((lines, index) => "# Slide " + (index + 1) + "\n" + lines.join("\n")).join("\n\n") + "\n";
  return { text, slides: slides.length, pictures, empty: slides.filter((lines) => !lines.length).length };
}
async function sampleFile(path, type) {
  const response = await fetch("samples/" + path);
  if (!response.ok) throw Error("The sample file " + path + " is missing.");
  return new File([await response.blob()], path.split("/").pop(), { type });
}
// Example: every kind of check in one review.
async function launchPack() {
  await api();
  reset();
  mode = "pack";
  await receive([await sampleFile("launch-pack/halcyon-partner-programme-approved-policy.txt", "text/plain"), await sampleFile("visual/approved-reference.png", "image/png")], "reference", false);
  await receive([await sampleFile("launch-pack/partner-webinar-deck.pptx", ""), await sampleFile("visual/new-version.png", "image/png")], "content", false);
  onboard();
}
// Example: the four posters as images. Gemini transcribes each one when you scan.
async function photos() {
  const engine = await api();
  const brief = engine.getPosterFiles().find((file) => !/\.pdf$/i.test(file.name));
  const names = engine.getPosterFiles().filter((file) => /\.pdf$/i.test(file.name)).map((file) => file.name.replace(/\.pdf$/i, ".png"));
  const pictures = await Promise.all(names.map((name) => sampleFile("poster-images/" + name, "image/png")));
  reset();
  mode = "photos";
  asOf = engine.POSTER_AS_OF;
  await receive([new File([brief.data], brief.name, { type: brief.type })], "reference", false);
  await receive(pictures, "content", false);
  factIndex = "all";
  onboard();
}
async function posters() {
  state("receive", "Opening the event posters…");
  const data = await (await api()).getPosterWorkspace();
  reset();
  mode = "posters";
  documents = data.documents;
  facts = data.approvedFacts;
  question = data.suggestedQuestion || data.sampleQuestions?.[0] || "";
  source = data.authoritativeDocumentId;
  asOf = data.asOf;
  for (const raw of engine.getPosterFiles()) {
    const doc = documents.find((d) => d.name === raw.name);
    if (doc) originals.set(doc.id, new File([raw.data], raw.name, { type: raw.type }));
  }
  factIndex = "all";
  onboard();
}
async function sample() {
  state("receive", "Opening the sample documents…");
  const data = await (await api()).getDemoWorkspace();
  reset();
  mode = "sample";
  documents = data.documents;
  facts = data.approvedFacts;
  question = data.suggestedQuestion || "";
  source = data.authoritativeDocumentId;
  asOf = data.asOf;
  for(const raw of engine.getDemoFiles()){
    const doc=documents.find(d=>d.name===raw.name);
    originals.set(doc.id,new File([raw.data],raw.name,{type:raw.type}));
  }
  factIndex=Math.max(0,facts.findIndex(isGrowth));
  onboard();
}
async function receive(files, role = "content", show = true) {
  if (!files.length) return;
  if (!documents.length && !images.length && !mode) { mode = "upload"; factIndex = "all"; }
  state("receive", "Reading " + files.length + (files.length === 1 ? " file…" : " files…"));
  const engine = await api(),
    accepted = [],
    failures = [];
  for (const file of files) {
    try {
      if (isImage(file)) {
        if (!full()) throw Error("images need the image reader, which is not available right now. Try again in a moment.");
        const fitted = await fitImage(file);
        if (!images.some((i) => i.file.name === fitted.name && i.file.size === fitted.size)) images.push({ id: "image" + (images.length + 1) + "_" + fitted.size, file: fitted, role });
        accepted.push(fitted);
        continue;
      }
      // A slide deck is read here as text, one section per slide; everything else goes to the engine as it is.
      const deck = isDeck(file) ? await readDeck(file) : null;
      const docs = await engine.ingest([deck ? new File([deck.text], file.name + " (slide text).txt", { type: "text/plain" }) : file]);
      if (!docs.length) throw Error("No document extracted");
      for (const d of docs) {
        if (!documents.some((x) => x.id === d.id)) {
          documents.push(d);
          originals.set(d.id, file);
          if (deck) decks.set(d.id, deck);
          if (role === "reference") references.add(d.id);
          accepted.push(d);
        }
      }
    } catch (e) {
      failures.push(file.name + " — " + e.message);
    }
  }
  if (role === "reference") {
    // The first readable text reference becomes the approved source; the first image, the approved look.
    const first = documents.find((d) => references.has(d.id) && ["ok", "partial"].includes(d.ingestion.status));
    if (!source && first) { source = first.id; facts = engine.extractApprovedFacts(first, { asOf }); factIndex = mode === "sample" ? 0 : "all"; }
    if (!visualReference) visualReference = images.find((i) => i.role === "reference")?.id ?? "";
  }
  if (accepted.length) result = verification = undefined; // what was checked before no longer covers everything here
  if (show) {
    if (full() && screen === "setup") setup();
    else if (documents.length || images.length) onboard();
    else setup();
  }
  errorBox.textContent = failures.join("\n");
  if (!show) { if (failures.length) throw Error(failures.join("\n")); if (accepted.length) pose("ack"); return; }
  if (!accepted.length) { if (documents.length) state("idle", "Review ingestion errors or choose another document.", failures.length ? "error" : undefined); }
  else if (screen === "setup") state("idle", !hasContent() ? "Got it. Now add the content you want checked." : source || visualReference ? "Got it. Add more, or run preflight." : "Got it. Now add the approved reference.", "ack");
  else state("idle", "Documents received. Choose the authoritative source.", "ack");
}
// Gemini reads each image to be checked, so the engine can check its text like any document.
// A failed read never stops the review: the image is listed as unread and can be retried.
async function readImages() {
  const todo = images.filter((i) => i.role === "content" && !i.docId);
  if (!todo.length || !source || !has("gemini")) return;
  await api();
  let done = 0;
  for (const image of todo) image.readError = null;
  state("reading", "Gemini is reading " + todo.length + (todo.length === 1 ? " image…" : " images…"));
  await Promise.all(todo.map(async (image) => {
    try {
      const doc = await readWithGemini(image.file);
      if (!documents.some((d) => d.id === doc.id)) documents.push(doc);
      originals.set(doc.id, image.file);
      image.docId = doc.id;
    } catch (error) { image.readError = error.message; }
    state("reading", "Gemini has finished " + ++done + " of " + todo.length + (todo.length === 1 ? " image…" : " images…"));
  }));
}
async function pdfPage(d, page, scale, excerpt = "") {
  const file = originals.get(d.id);
  if (!file) throw Error("No original file");
  const pdfjs = await import("./engine/preflight-pdf.js");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./engine/pdf.worker.min.mjs", import.meta.url).href;
  let task = pdfCache.get(d.id);
  if (!task) {
    task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    pdfCache.set(d.id, task);
  }
  const pdf = await task.promise;
  const pageNo = Math.min(pdf.numPages, Math.max(1, Number(page) || 1));
  const p = await pdf.getPage(pageNo), vp = p.getViewport({ scale });
  const sheet = document.createElement("canvas");
  sheet.width = vp.width;
  sheet.height = vp.height;
  await p.render({ canvas: sheet, viewport: vp }).promise;
  // Outline the quoted words on the page itself, using the positions PDF.js reports for the page's own text.
  let top = null;
  const wanted = excerpt.replace(/\s+/g, "");
  if (wanted) {
    const items = (await p.getTextContent()).items.filter((item) => item.str && item.str.trim());
    let joined = "";
    const owner = [];
    items.forEach((item, index) => { for (const ch of item.str.replace(/\s+/g, "")) { joined += ch; owner.push(index); } });
    const at = joined.indexOf(wanted);
    if (at >= 0) {
      const ctx = sheet.getContext("2d");
      for (const index of new Set(owner.slice(at, at + wanted.length))) {
        const item = items[index], m = pdfjs.Util.transform(vp.transform, item.transform);
        const height = Math.hypot(m[2], m[3]), width = item.width * scale;
        const box = [m[4] - 6, m[5] - height - 4, width + 12, height * 1.3 + 8];
        ctx.fillStyle = "#ffd84d40";
        ctx.fillRect(...box);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffd84d";
        ctx.strokeRect(...box);
        top = top === null ? box[1] : Math.min(top, box[1]);
      }
    }
  }
  return { sheet, pageNo, pages: pdf.numPages, top };
}
// A small picture of the first page of a PDF, drawn from the uploaded file itself.
function thumbnail(d, parent) {
  if (d.type !== "pdf" || !originals.has(d.id) || !["ok", "partial", "ocr_required"].includes(d.ingestion.status)) return;
  const slot = element("span", "", parent, "studio-thumb");
  slot.setAttribute("aria-hidden", "true");
  pdfPage(d, 1, 0.42).then(({ sheet }) => { if (slot.isConnected) slot.append(sheet); }).catch(() => slot.remove());
}
function preview(d, excerpt = "", page = 1, drawPage = true) {
  if (!d) return;
  const host = element("div", "", view, "studio-preview");
  host.tabIndex = 0;
  host.setAttribute("aria-label", "Document preview");
  const text = excerpt ? (d.pages[page-1]?.text ?? "") : content(d);
  const i = excerpt ? text.indexOf(excerpt) : -1;
  if (i >= 0) {
    host.append(text.slice(0, i));
    element("mark", excerpt, host);
    host.append(text.slice(i + excerpt.length));
    host.scrollTop = host.querySelector("mark").offsetTop - host.offsetTop - 20;
  } else host.textContent = text || "No text preview available.";
  const file = originals.get(d.id);
  if (!file) return;
  if (readings.has(d.id)) {
    const reading = readings.get(d.id);
    const label = document.createElement("p");
    label.textContent = "Original " + (isImage(file) ? "image" : "scan") + " · text below read by " + by(reading);
    if (isImage(file)) {
      const picture = document.createElement("img");
      picture.alt = "Original image of " + file.name;
      picture.src = URL.createObjectURL(file);
      picture.onload = () => URL.revokeObjectURL(picture.src);
      host.prepend(label, picture);
      host.classList.add("has-page");
    } else if (drawPage) pdfPage(d, 1, 1.25).then(({ sheet }) => { if (host.isConnected) { host.prepend(label, sheet); host.classList.add("has-page"); } }).catch(() => {});
    return;
  }
  if (d.type !== "pdf") {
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
  if (!drawPage) return;
  pdfPage(d, page, 1.25, excerpt).then(({ sheet, pageNo, pages, top }) => {
    if (!host.isConnected) return;
    const label = document.createElement("p");
    label.textContent = "Original PDF · page " + pageNo + " of " + pages;
    host.prepend(label, sheet);
    host.classList.add("has-page");
    // Bring the outlined words into view inside the preview.
    if (top !== null) host.scrollTop = Math.max(0, sheet.offsetTop - host.offsetTop + top * (sheet.clientHeight / sheet.height) - host.clientHeight / 2);
  }).catch((e) =>
    element("p", "PDF preview unavailable · " + e.message, host),
  );
}
const canCompare = () => has("gemini") && Boolean(visualReference) && images.some((i) => i.role === "content");
// Say, before anything runs, which checks this content calls for and which it does not.
function plan(parent = view) {
  const box = element("div", "", parent, "studio-plan");
  element("h4", "What will run when you scan", box);
  const row = (name, text, on) => { const line = element("p", "", box); line.dataset.on = String(on); element("b", name, line); element("span", text, line); };
  const d = documents.find((d) => d.id === source), others = documents.filter((x) => x.id !== source).length, pictures = images.filter((i) => i.role === "content"), look = images.find((i) => i.id === visualReference);
  row("Fixed rules", !d ? "Not run: there is no approved text reference." : facts.length ? facts.length + " approved facts checked in " + (others + (has("gemini") ? pictures.length : 0)) + " documents, in this browser." : "Nothing to verify: the approved source states no price, date, time, limit, feature or response time.", Boolean(d && facts.length));
  if (pictures.length && d) row("Reading images · Gemini", has("gemini") ? pictures.length + (pictures.length === 1 ? " image is" : " images are") + " read first, so the rules and the meaning review can check the words in " + (pictures.length === 1 ? "it." : "them.") : "Off: " + (caps.gemini?.problem || "Gemini is not configured") + ".", has("gemini"));
  row("Meaning · OpenAI", !d ? "Not run: there is no approved text reference." : has("openai") ? "The wording of " + (others + pictures.length) + " documents is compared with the approved source. Reports need a person's review." : "Off: " + (caps.openai?.problem || "OpenAI is not configured") + ".", Boolean(d && has("openai")));
  row("Visual comparison · Gemini", !pictures.length ? "Not needed: there are no images to check." : !look ? "Not run: choose an approved visual reference above." : has("gemini") ? pictures.length + (pictures.length === 1 ? " image" : " images") + " compared with " + look.file.name + ". Reports need a person's review." : "Off: " + (caps.gemini?.problem || "Gemini is not configured") + ".", canCompare());
  if (decks.size) row("Slide decks", "Slide text only, with slide numbers. Pictures, charts and layout inside a deck are not analysed.", false);
}
function onboard(keep = false) {
  show("onboard", "Approved sources");
  if (keep !== true) result = verification = undefined;
  syncNav();
  clear();
  state("idle", "Review the source and its approved facts before scanning.");
  roles();
  if (mode === "photos") element("p", "Poster Photos · the four fictional Halcyon Systems posters as pictures. Gemini reads them when you scan; the engine then checks the text against the brief.", view, "studio-intro");
  if (mode === "pack") element("p", "Partner Launch Pack · fictional material for Halcyon Systems. References: the approved partner policy and the approved summit banner. To check: a webinar slide deck and a new banner.", view, "studio-intro");
  if (mode === "posters") element("p", "Event Poster Challenge · fictional posters for Halcyon Systems. The approved event brief is the source of truth; every poster is checked against it.", view, "studio-intro");
  if (mode === "sample") element("p", "Enterprise Content Audit · fictional documents for Halcyon Systems' product Tessera Relay. The approved fact sheet is the source of truth.", view, "studio-intro");
  element("h3", "Select approved source");
  const label = element("label", "Authoritative document"),
    select = element("select", "", label);
  element("option", "Choose a document", select).value = "";
  for (const d of documents) {
    const n = pages(d).length;
    const opt = element(
      "option",
      shown(d) + (n ? " · " + n + (d.type === "pdf" ? " page" : " section") + (n === 1 ? "" : "s") : ""),
      select,
    );
    opt.value = d.id; opt.disabled = !["ok","partial"].includes(d.ingestion.status);
  }
  select.value = source;
  select.onchange = () => {
    source = select.value;
    facts = source ? engine.extractApprovedFacts(documents.find(d=>d.id===source),{asOf}) : [];
    factIndex=mode==="sample"?0:"all";changed=[];approvedChanged("the approved source");onboard();
  };
  singleSourceNotice();
  if (full() && images.length) {
    const label = element("label", "Approved visual reference"), choice = element("select", "", label);
    element("option", "None · do not compare images", choice).value = "";
    for (const image of images) element("option", image.file.name, choice).value = image.id;
    choice.value = visualReference;
    choice.onchange = () => {
      visualReference = choice.value;
      // The chosen image is the approved look; every other image is content to check.
      for (const image of images) { image.role = image.id === visualReference ? "reference" : "content"; image.comparison = null; }
      approvedChanged("the approved visual reference");
      onboard();
    };
  }
  const d = documents.find((d) => d.id === source);
  if (d) {
    const details=element("details");
    element("summary","Review "+facts.length+" extracted facts",details);
    for(const fact of facts){
      element("p",factLabel(fact),details);
      element("blockquote",fact.evidence?.excerpt || "Reviewer-approved change awaiting source correction",details);
    }
    if(!facts.length)element("p",has("openai")?"The rules found no price, date, time, feature, limit or response-time fact in this source, so they have nothing to verify. You can still scan: OpenAI can compare the meaning of the other documents with this source, for a person to review.":"No supported price, date, feature, limit or response-time facts were extracted. Choose another source.");
    if(facts.length===1 && facts[0].evidence){
      const excerpt=element("blockquote",facts[0].evidence.excerpt);
      button("Approve passage",()=>{excerpt.setAttribute("aria-label","Approved source passage");state("approval","Source passage approved. Run the scan.")});
    }
  }
  if (full()) plan();
  if (d ? facts.length || (full() && (has("openai") || canCompare())) : full() && canCompare()) button(full() ? "Run preflight" : "Scan documents", scan, view, true);
  element("h3", "Document previews");
  const pdfs = documents.filter((d) => d.type === "pdf" && originals.has(d.id) && ["ok", "partial", "ocr_required"].includes(d.ingestion.status));
  if (pdfs.length) {
    const wall = element("div", "", view, "studio-wall");
    for (const d of pdfs) {
      const figure = element("figure", "", wall);
      thumbnail(d, figure);
      element("figcaption", d.name.replace(/\.pdf$/i, "") + " · first of " + pages(d).length + (pages(d).length === 1 ? " page" : " pages"), figure);
    }
  }
  if (images.length) {
    const wall = element("div", "", view, "studio-wall");
    for (const image of images) {
      const figure = element("figure", "", wall), slot = element("span", "", figure, "studio-thumb"), picture = element("img", "", slot);
      picture.alt = "";
      picture.src = URL.createObjectURL(image.file);
      picture.onload = () => URL.revokeObjectURL(picture.src);
      element("figcaption", image.file.name + " · " + (image.role === "reference" ? "approved visual reference" : image.docId ? "read by " + (readings.get(image.docId).fallbackFor ? "OpenAI (fallback)" : "Gemini") + " in " + seconds(readings.get(image.docId).ms) : image.readError ? "not read: " + image.readError : "image to check"), figure);
    }
  }
  button("Add documents", setup);
  for (const doc of documents) {
    const detail = element("details");
    element("summary", shown(doc)+" · "+(decks.has(doc.id)?"slide text · ":readings.has(doc.id)?"read by Gemini · ":"")+doc.ingestion.status.replaceAll("_"," "), detail);
    element("p",doc.ingestion.message,detail);
    const deck = decks.get(doc.id);
    if (deck) element("p", "Slide text taken from " + deck.slides + (deck.slides === 1 ? " slide" : " slides") + " of the .pptx, one section per slide. Not analysed: " + (deck.pictures ? deck.pictures + (deck.pictures === 1 ? " picture" : " pictures") + ", " : "") + "charts, layout and speaker notes." + (deck.empty ? " " + deck.empty + (deck.empty === 1 ? " slide has" : " slides have") + " no text." : ""), detail, "studio-source");
    const reading = readings.get(doc.id);
    if (reading) {
      element("p", "Read by " + by(reading) + " in " + seconds(reading.ms) + ". This is a transcription only: whether any of it is correct is decided by the engine when you scan.", detail, "studio-source");
      if (reading.claims.length) {
        element("small", "Claims pointed out by the reader, each quoted from its own transcription", detail);
        const list = element("ul", "", detail, "studio-claims");
        for (const claim of reading.claims) element("li", claim.subject + " · " + claim.category + " · " + claim.value + " · “" + claim.quote + "”", list);
      }
      if (reading.dropped.length) element("p", reading.dropped.length + (reading.dropped.length === 1 ? " claim was" : " claims were") + " discarded because the quoted words are not in the transcription.", detail);
    }
    if (doc.ingestion.status === "ocr_required" && originals.has(doc.id) && has("gemini")) {
      detail.open = true;
      button("Read this scan with Gemini", async () => {
        state("reading", "Gemini is reading " + doc.name + "…");
        const file = originals.get(doc.id);
        try {
          const fresh = await readWithGemini(file);
          documents = documents.map((d) => (d.id === doc.id ? fresh : d));
          originals.set(fresh.id, file);
          onboard();
          state("idle", "Gemini read the scan. Check its text, then scan.");
        } catch (error) {
          errorBox.textContent = doc.name + " — " + error.message;
          state("insufficient_evidence", "The scan stays unread. The engine will not check it.");
        }
      }, detail);
    }
    for(const w of doc.warnings)element("p",[w.page?"Page "+w.page:"",w.message].filter(Boolean).join(" · "),detail);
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
function isGrowth(f){return f.category==="pricing" && f.scope.plan==="Growth" && f.scope.currency==="USD" && f.scope.billingPeriod==="monthly" && !f.effectiveUntil}
async function scan(before) {
  const token = ++scanToken;
  const issueCount = (list) => list.filter((f) => ["conflict", "outdated"].includes(f.status)).length;
  const had = result ? issueCount(result.findings) : null;
  verification = undefined;
  // A first run gets its own screen; a re-run after a correction or a changed fact stays with the findings.
  const staged = full() && !before && screen !== "results";
  result = undefined;
  lastSettle = "";
  brand.clear();
  if (staged) { phase = "reading"; analysis(); }
  if (full()) await readImages();
  if (staged) { phase = "rules"; analysis(); }
  state("inspect", "Comparing approved claims…");
  // With no approved text reference there is nothing for the rules to do; images may still be compared.
  const data = !source ? { findings: [], documentStatuses: [] } : await (
    await api()
  ).scan({ documents, approvedFacts: facts, asOf }, (event) =>
    state(
      "inspect",
      typeof event === "string"
        ? event
        : event.phase+" · "+event.completed+" / "+event.total+(event.documentName?" · "+event.documentName:""),
    ),
  );
  if (!Array.isArray(data?.findings))
    throw Error("The engine returned an incomplete scan.");
  const fewer = had !== null && issueCount(data.findings) < had; // a correction really removed a finding
  changed=before ? data.findings.filter(f=>before.get(f.id)!==f.status) : [];
  changedFrom = before ?? null; changedFresh = true;
  opinion = draft = suggestion = null; modelProblem = ""; notes.clear();
  // In the full app the two model checks are about to start; show them as running from the first frame.
  checks = full() ? { meaning: { state: "running", since: Date.now(), text: "Starting the meaning review" }, visual: { state: "running", since: Date.now(), text: "Starting the visual comparison" } } : { meaning: null, visual: null };
  result = data;
  selected = null;
  if (staged) { phase = "ai"; analysis(); settle(openItems(data.findings)); }
  else results();
  if (fewer && dialog.dataset.state !== "verified") celebrate();
  if (full()) void autoChecks(token);
}
// The meaning review and the visual comparison start by themselves after the rules, and do not
// hold the screen: findings appear as each finishes, and a failure is shown with a retry.
// What an approved-fact change did, kept on screen through every later redraw of the same scan.
let changedFrom = null, changedFresh = false;
function changes() {
  const impact = view.querySelector(".impact-branches");
  if (!changedFrom || !impact) return;
  const updates = element("section", "", view);
  impact.after(updates);
  element("h4", changed.length + " findings changed status", updates);
  for (const finding of changed) {
    const row = element("p", shown(documents.find((d) => d.id === finding.documentId)) + " · " + finding.location + " · " + changedFrom.get(finding.id) + " → " + finding.status, updates);
    row.dataset.changedFinding = finding.id;
    if (changedFresh && !matchMedia("(prefers-reduced-motion: reduce)").matches) row.animate([{ backgroundColor: "#7954e844" }, { backgroundColor: "transparent" }], 500);
  }
  changedFresh = false;
}
// The run in progress, told through four milestones. Every status comes from what has really happened:
// nothing here is timed, estimated or assumed.
function milestones() {
  const pictures = images.filter((i) => i.role === "content"), unread = pictures.filter((i) => i.readError), docs = documents.filter((d) => !readings.has(d.id)).length;
  const count = (n, one, many) => n + " " + (n === 1 ? one : many), after = (name) => ["reading", "rules", "ai", "done"].indexOf(phase) > ["reading", "rules", "ai", "done"].indexOf(name);
  const list = [];
  list.push(["Reading your content", phase === "reading" ? "processing" : unread.length ? "failed" : "completed",
    phase === "reading" ? dialog.querySelector("#guide").textContent : unread.length ? count(unread.length, "image", "images") + " could not be read, so the words in " + (unread.length === 1 ? "it" : "them") + " were not checked. You can retry from the findings." : count(docs, "document", "documents") + (images.length ? " and " + count(images.length, "image", "images") : "") + " read."]);
  const issues = result ? result.findings.filter((f) => ["conflict", "outdated"].includes(f.status)).length : 0;
  list.push(["Comparing approved facts", !after("reading") ? "pending" : phase === "rules" ? "processing" : !source || !facts.length ? "incomplete" : "completed",
    !after("reading") ? "" : phase === "rules" ? "The fixed rules are running in this browser." : !source ? "Not run: there is no approved text reference." : !facts.length ? "Nothing to verify: the approved source states no price, date, time, limit, feature or response time." : count(facts.length, "approved fact", "approved facts") + " checked by fixed rules · " + count(issues, "finding", "findings") + "."]);
  if (brand.active()) for (const row of brand.milestoneRows()) list.push(!after("reading") ? [row[0], "pending", ""] : row);
  const both = [checks.meaning, checks.visual], running = both.filter((c) => c?.state === "running"), failed = both.filter((c) => c?.state === "failed");
  const ran = both.filter((c) => c?.state === "done").length;
  list.push(["Reviewing meaning and visuals", !after("rules") ? "pending" : running.length ? "processing" : failed.length ? "failed" : !ran ? "incomplete" : "completed",
    !after("rules") ? "" : running.length ? running.map((c) => c.text).join(" · ") + "…" : failed.length ? "Did not finish: " + failed.map((c) => c.error).join(" · ") + " You can retry from the findings." : !ran ? "Not run: " + both.map((c) => c?.why).filter(Boolean).join("; ") + "." : [checks.meaning?.state === "done" ? "Meaning reviewed by OpenAI" : "", checks.visual?.state === "done" ? "images compared" + (images.some((i) => i.comparison?.fallbackFor) ? " by OpenAI, standing in for Gemini" : " by Gemini") : ""].filter(Boolean).join(" · ") + ". Each report needs a person's review."]);
  list.push(["Preparing findings", phase === "done" ? "completed" : phase === "ai" && !running.length && !brand.running().length ? "processing" : "pending", phase === "done" ? "Opening the findings." : ""]);
  return list;
}
function analysis() {
  show("analysis", "Let's check your content.");
  clear();
  const wrap = element("div", "", view, "analysis"), list = element("ol", "", wrap, "milestones");
  list.setAttribute("aria-label", "Progress");
  const marks = { pending: "", processing: "", completed: "✓", incomplete: "!", failed: "×" }, words = { pending: "Pending", processing: "In progress", completed: "Completed", incomplete: "Incomplete", failed: "Failed" };
  milestones().forEach(([name, step, detail], index) => {
    const item = element("li", "", list);
    item.dataset.step = step;
    element("span", marks[step] || (step === "pending" ? String(index + 1) : ""), item, "ms-mark").setAttribute("aria-hidden", "true");
    const text = element("div", "", item);
    element("b", name, text);
    if (detail) element("span", detail, text, "detail");
    element("span", words[step], text, "status");
  });
  const side = element("div", "", wrap, "analysis-files");
  element("h4", "Checked against", side);
  fileList(side, "reference", null, false);
  element("h4", "Being checked", side);
  fileList(side, "content", null, false);
  roles();
  if (phase === "ai" || phase === "done") button("View findings now", results, view);
}
function redraw() {
  if (!result) return;
  if (screen === "analysis") {
    const waiting = ["meaning", "visual"].some((name) => checks[name]?.state === "running") || brand.running().length > 0, token = scanToken;
    if (waiting) { analysis(); settle(openItems(result.findings)); return; }
    // Every check has reported. Show the finished list for a moment, then open the findings.
    phase = "done";
    analysis();
    setTimeout(() => { if (screen === "analysis" && token === scanToken) results(); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900);
    return;
  }
  if (screen !== "results") return;
  const body = dialog.querySelector(".studio-body"), y = [body?.scrollTop ?? 0, dialog.scrollTop];
  results();
  if (body) body.scrollTop = y[0];
  dialog.scrollTop = y[1];
}
function refresh(token) {
  if (token !== scanToken) return;
  if (busy) pending = true;
  else redraw();
}
async function autoChecks(token) {
  const jobs = [], look = images.find((i) => i.id === visualReference), pictures = images.filter((i) => i.role === "content");
  if (source && has("openai")) jobs.push(runMeaning(token));
  else checks.meaning = { state: "off", why: !source ? "there is no approved text reference" : caps.openai?.problem || "OpenAI is not configured" };
  if (look && pictures.length && has("gemini")) jobs.push(runVisual(token, look, pictures));
  else checks.visual = { state: "off", why: !pictures.length ? "there are no images to check" : !look ? "no approved visual reference was chosen" : caps.gemini?.problem || "Gemini is not configured" };
  if (brand.active()) jobs.push(brand.runChecks(token));
  else brand.clear();
  refresh(token);
  await Promise.allSettled(jobs);
}
async function runMeaning(token) {
  const candidates = unjudged(result.findings), passages = passageList();
  if (!candidates.length || !passages.length) {
    opinion = { kept: [], discarded: [], candidates, passages, model: caps.openai.model, ms: 0 };
    checks.meaning = { state: "done" };
    return refresh(token);
  }
  checks.meaning = { state: "running", since: Date.now(), text: "OpenAI is reading " + candidates.length + " statements against the approved source" };
  refresh(token);
  try {
    const reply = await model("review", { statements: candidates.map(({ id, document, text }) => ({ id, document, text })), passages });
    if (token !== scanToken) return;
    opinion = { ...reply, candidates, passages };
    checks.meaning = { state: "done" };
  } catch (error) {
    if (token !== scanToken) return;
    checks.meaning = { state: "failed", error: error.message };
  }
  refresh(token);
}
async function runVisual(token, look, pictures) {
  const todo = pictures.filter((image) => !image.comparison || image.comparedWith !== look.id);
  const packed = async (file) => ({ mimeType: file.type || "image/png", dataBase64: await base64(file) });
  if (todo.length) {
    checks.visual = { state: "running", since: Date.now(), text: "Gemini is comparing " + todo.length + (todo.length === 1 ? " image" : " images") + " with " + look.file.name };
    refresh(token);
    const reference = await packed(look.file);
    for (const image of todo) {
      try {
        image.compareError = null;
        image.comparison = await model("compare", { reference, candidate: await packed(image.file) });
        image.comparedWith = look.id;
      } catch (error) { image.comparison = null; image.compareError = error.message; }
      if (token !== scanToken) return;
    }
  }
  const failed = pictures.filter((image) => image.compareError);
  checks.visual = failed.length ? { state: "failed", error: failed[0].compareError } : { state: "done" };
  refresh(token);
}
setInterval(() => { for (const node of dialog.querySelectorAll("[data-since]")) node.textContent = Math.round((Date.now() - Number(node.dataset.since)) / 1000) + " s"; }, 1000);
// What still stands between this content and publication. AI findings count until a person settles them.
function openItems(findings) {
  const rules = findings.filter((f) => ["conflict", "outdated"].includes(f.status));
  const meaning = (opinion?.kept ?? []).filter((item) => item.relation !== "agrees" && !reviewed.has(meaningKey(item)));
  const visual = images.flatMap((image) => (image.role === "content" ? image.comparison?.differences ?? [] : []).map((difference, index) => ({ image, difference, index }))).filter((entry) => !reviewed.has("v|" + entry.image.id + "|" + entry.index));
  const pictures = images.filter((i) => i.role === "content"), unread = pictures.filter((i) => i.readError), unreadable = documents.filter((d) => !["ok", "partial"].includes(d.ingestion.status));
  const running = [...["meaning", "visual"].filter((name) => checks[name]?.state === "running"), ...brand.running().map((name) => "brand-" + name)];
  const brandOpen = brand.active() ? brand.open() : [];
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  // Everything relevant that did not happen. While this list is not empty the verdict cannot be a pass.
  const gaps = [];
  if (!source) gaps.push("there is no approved text reference, so no wording or fact was checked");
  else if (!facts.length && checks.meaning?.state !== "done") gaps.push("no fact or wording was verified: the approved source states no checkable fact and the meaning review did not run");
  if (checks.meaning?.state === "failed") gaps.push("the meaning review did not finish (" + checks.meaning.error + ")");
  if (source && !has("openai")) gaps.push("meaning was not checked: " + (caps.openai?.problem || "OpenAI is off"));
  if (opinion && opinion.candidates.length >= 60) gaps.push("only the first 60 statements were read for meaning");
  if (checks.visual?.state === "failed") gaps.push(plural(pictures.filter((i) => i.compareError).length, "image was", "images were") + " not compared (" + checks.visual.error + ")");
  // With a brand in use, the images are inspected against its approved logo; that is the approved look.
  if (pictures.length && !visualReference && !(brand.active() && brand.checks().visual?.state === "done")) gaps.push(plural(pictures.length, "image was", "images were") + " not compared with an approved image: none was chosen");
  if (pictures.length && visualReference && !has("gemini")) gaps.push("images were not compared: " + (caps.gemini?.problem || "Gemini is off"));
  if (unread.length) gaps.push(plural(unread.length, "image", "images") + " could not be read, so the words in " + (unread.length === 1 ? "it were" : "them were") + " not checked: " + unread.map((i) => i.file.name).join(", "));
  if (unreadable.length) gaps.push(plural(unreadable.length, "document", "documents") + " could not be read and " + (unreadable.length === 1 ? "was" : "were") + " not checked: " + unreadable.map((d) => shown(d) + " (" + d.ingestion.status.replaceAll("_", " ") + ")").join(", "));
  const unseen = [...decks.values()].reduce((sum, deck) => sum + deck.pictures, 0);
  if (unseen) gaps.push(plural(unseen, "picture", "pictures") + " inside slide decks " + (unseen === 1 ? "was" : "were") + " not analysed");
  if (otherReferences().length) gaps.push(plural(otherReferences().length, "extra reference was", "extra references were") + " checked as content, not used as an approved source");
  const fallbacks = [...readings.values(), ...images.map((i) => i.comparison).filter(Boolean)].filter((reply) => reply.fallbackFor).length;
  if (brand.active()) gaps.push(...brand.gaps());
  return { rules, meaning, visual, brand: brandOpen, unread, unreadable, running, gaps, fallbacks, open: rules.length + meaning.length + visual.length + brandOpen.length };
}
// One place decides the verdict, for the panel, for Pip and for the exported report.
function verdictOf(items) {
  if (items.running.length) return ["running", "Checks are still running"];
  const gaps = items.gaps.length ? " · " + items.gaps.length + (items.gaps.length === 1 ? " check incomplete" : " checks incomplete") : "";
  if (items.open) return ["open", "Not ready to publish · " + items.open + " open " + (items.open === 1 ? "item" : "items") + gaps];
  if (items.gaps.length) return ["unconfirmed", "Not confirmed" + gaps];
  return ["ready", "No open items · every check that applies has run"];
}
function meaningKey(item) {
  const statement = opinion?.candidates.find((entry) => entry.id === item.statementId);
  return "m|" + statement?.documentId + "|" + statement?.text;
}
function settle(items) {
  const ai = items.meaning.length + items.visual.length, rules = items.rules.length, brandOpen = items.brand.length;
  const runningCheck = (name) => (name.startsWith("brand-") ? brand.checks()[name.slice(6)] : checks[name]);
  if (items.running.length) { lastSettle = ""; return state(items.running.includes("meaning") || items.running.includes("brand-language") ? "reviewing" : "reading", (rules ? rules + " rule " + (rules === 1 ? "finding" : "findings") + " so far. " : source ? "The rules found nothing. " : "") + runningCheck(items.running[0]).text + "…"); }
  // A correction made through "Replace asset & re-check": a small nod if the brand findings went down.
  if (brandBefore !== null) { if (brandOpen < brandBefore) celebrate(); brandBefore = null; }
  // A request that failed is never good news: Pip looks concerned, whatever else was found.
  const failed = ["meaning", "visual"].some((name) => checks[name]?.state === "failed") || brand.failed().length > 0 || items.unread.length > 0;
  const key = [rules, ai, brandOpen, items.gaps.length, failed].join("|"), fresh = key !== lastSettle;
  lastSettle = key;
  const react = (first, rest) => (fresh ? (failed ? "error" : first) : rest);
  if (rules) return state("conflict", rules + " findings need review." + (ai ? " " + ai + " AI " + (ai === 1 ? "finding also needs" : "findings also need") + " a person." : ""), react(undefined, "concerned"));
  if (brandOpen) return state("conflict", (source ? "No rule findings. " : "") + brandOpen + " brand " + (brandOpen === 1 ? "finding needs" : "findings need") + " review." + (ai ? " " + ai + " AI " + (ai === 1 ? "finding also needs" : "findings also need") + " a person." : ""), react(undefined, "concerned"));
  if (ai) return state("approval", (source ? "No rule findings. " : "") + ai + " AI " + (ai === 1 ? "finding needs" : "findings need") + " a person's review before publishing.", react(undefined, "awaiting"));
  if (items.gaps.length) return state("insufficient_evidence", "Nothing open, but " + (items.gaps.length === 1 ? "one check is" : items.gaps.length + " checks are") + " incomplete. This is not a pass." + (failed ? " Retry the check that did not finish." : ""), react(undefined, "idle"));
  // The only place Pip celebrates: nothing open, nothing incomplete, nothing failed.
  if (fresh) dialog.dataset.celebrated = String(Number(dialog.dataset.celebrated ?? 0) + 1);
  return state("verified", "No open items. Every check that applies has run.", fresh ? undefined : "idle");
}
function readiness(items) {
  const verdict = verdictOf(items);
  const box = element("div", "", view, "studio-ready");
  box.dataset.verdict = verdict[0];
  element("small", "Publication readiness", box);
  element("h4", verdict[1], box);
  const line = (status, name, text) => { const entry = element("p", "", box); entry.dataset.check = status; element("b", name, entry); return element("span", text, entry); };
  const row = (name, check, count, done, noun) => {
    const status = !check ? "waiting" : check.state;
    const text = line(status, name, "");
    if (status === "running") { text.textContent = check.text + " · "; element("span", "0 s", text).dataset.since = check.since; }
    else text.textContent = status === "off" ? "Not run: " + check.why + "." : status === "failed" ? "Did not finish: " + check.error : status === "waiting" ? "Starting…" : count ? count + " " + noun + (count === 1 ? "" : "s") + " open" : done;
  };
  row("Fixed rules", !source ? { state: "off", why: "there is no approved text reference" } : !facts.length ? { state: "off", why: "the approved source states no price, date, time, limit, feature or response time" } : { state: "done" }, items.rules.length, result.findings.filter((f) => f.status === "verified").length + " statements verified against " + facts.length + " approved facts.", "finding");
  row("Meaning · OpenAI", checks.meaning, items.meaning.length, opinion ? "Read " + opinion.candidates.length + " statements; nothing open." : "", "AI finding");
  row(images.some((i) => i.comparison?.fallbackFor) ? "Visual · OpenAI (fallback)" : "Visual · Gemini", checks.visual, items.visual.length, "Compared " + images.filter((i) => i.comparison).length + (images.filter((i) => i.comparison).length === 1 ? " image" : " images") + "; nothing open.", "AI finding");
  if (brand.active()) for (const r of brand.rows()) row(r.name, r.check, r.count, r.done, r.noun);
  for (const gap of items.gaps) line("gap", "Not checked", gap.charAt(0).toUpperCase() + gap.slice(1) + ".");
  if (items.unread.length) button("Retry reading " + (items.unread.length === 1 ? "the image" : "the images"), scan, box);
  if (items.fallbacks) line("note", "Fallback used", "Gemini did not answer " + (items.fallbacks === 1 ? "one request" : items.fallbacks + " requests") + "; OpenAI did that work instead and each result is labelled.");
  if (reopened) line("note", "Re-verified", "You changed " + reopened.what + ". Every check ran again" + (reopened.decisions ? ", and " + reopened.decisions + (reopened.decisions === 1 ? " earlier reviewer decision was" : " earlier reviewer decisions were") + " withdrawn" : "") + ".");
}
const severity=["conflict","outdated","insufficient_evidence","verified","historical"];
// When a flagged value also appears, correctly, for a different event or plan, say why
// that one was left alone. Every word of the explanation comes from the engine's findings.
function sameValueOtherSubject(findings) {
  const fact = (f) => facts.find((x) => x.id === f.factId);
  const same = (a, b) => String(a ?? "").replace(/\s+/g, "").toLowerCase() === String(b ?? "").replace(/\s+/g, "").toLowerCase();
  const notes = [];
  for (const wrong of findings.filter((f) => ["conflict", "outdated"].includes(f.status) && fact(f))) {
    for (const fine of findings) {
      const a = fact(wrong), b = fact(fine);
      if (fine.status !== "verified" || !b || fine.documentId === wrong.documentId || b.key !== a.key || b.subject === a.subject) continue;
      if (!same(fine.claimValue, wrong.claimValue)) continue;
      if (notes.some((n) => n.fine.id === fine.id)) continue;
      notes.push({ wrong, fine, a, b });
    }
  }
  if (!notes.length) return;
  const box = element("section", "", view, "studio-why");
  element("h4", "Same value, different " + (notes[0].a.category === "time" || notes[0].a.category === "date" ? "event" : "subject") + ": not a contradiction", box);
  const name = (id) => documents.find((d) => d.id === id)?.name ?? "";
  for (const { wrong, fine, a, b } of notes) {
    element("p", name(fine.documentId) + " also says “" + fine.excerpt + "”, the same value that is flagged in " + name(wrong.documentId) + ". It is about " + b.subject + ", not " + a.subject + ", so it is checked against that event's own approved fact (" + engine.describeFact(b) + ") and matches.", box);
    element("blockquote", fine.reason, box);
  }
}
const sentences = (d) => pages(d).flatMap((page) => pageText(page).split(/(?<=[.!?])\s+|\n+/).map((raw) => ({ raw: raw.trim(), text: raw.replace(/\s+/g, " ").trim(), page: page.number })));
// The approved source, sentence by sentence: what OpenAI is allowed to compare against and quote from.
function passageList() {
  const d = documents.find((d) => d.id === source);
  return d ? sentences(d).map((entry) => entry.text).filter((text) => text.split(" ").length >= 4 && text.length <= 500).slice(0, 150).map((text, index) => ({ id: "p" + (index + 1), text })) : [];
}
// Statements whose meaning no rule has judged. The rules compare exact values, so a sentence they
// verified can still be worded misleadingly; sentences they already flagged are left out.
function unjudged(findings) {
  const flat = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const out = [], seen = new Set();
  const touching = (id, text, statuses) => findings.some((f) => f.documentId === id && statuses.includes(f.status) && f.excerpt && (flat(f.excerpt).includes(text) || text.includes(flat(f.excerpt))));
  for (const d of documents) {
    if (d.id === source || !["ok", "partial"].includes(d.ingestion.status)) continue;
    for (const entry of sentences(d)) {
      const { text } = entry;
      if (text.split(" ").length < 4 || text.length > 400 || seen.has(d.id + text) || out.length >= 60 || touching(d.id, text, ["conflict", "outdated", "historical"])) continue;
      seen.add(d.id + text);
      out.push({ id: "s" + (out.length + 1), documentId: d.id, document: shown(d), text, raw: entry.raw, page: entry.page, why: touching(d.id, text, ["verified"]) ? "the rules verified a value in it; its wording was not judged" : touching(d.id, text, ["insufficient_evidence"]) ? "the rules could not tie it to one approved fact" : "no rule covers this wording" });
    }
  }
  return out;
}
// Independent online evidence for one claim. It is shown beside the finding and changes nothing:
// the approved source stays the authority, and only links the search really returned are listed.
function onlineEvidence(parent, claim) {
  if (!has("openai")) return;
  const found = online.get(claim);
  if (!found) {
    const lookup = button("Check public sources", async () => {
      state("reviewing", "Searching public sources for this claim…");
      online.set(claim, await model("online", { claim }).catch((error) => ({ failed: error.message })));
      results();
      state("evidence", "Public sources are shown beside the finding. They do not change it.");
    }, parent);
    lookup.dataset.online = "ask";
    return;
  }
  const box = element("div", "", parent, "studio-online");
  box.dataset.online = found.failed ? "failed" : found.verdict;
  if (found.failed) { element("small", "Online evidence · the search did not finish: " + found.failed, box); button("Try again", () => { online.delete(claim); results(); }, box); return; }
  const says = { supported: "say the same", contradicted: "say something different" }[found.verdict];
  const heading = found.grade === "evidence" ? "Online evidence · page text confirmed · public sources " + says
    : found.grade === "lead" ? "Online research lead · not confirmed · the search suggests public sources " + says
    : found.verdict === "not_found" ? "Online check · no usable public source found" : "Online check · the search gave no clear answer";
  box.dataset.grade = found.grade;
  element("small", heading + " · OpenAI web search (" + found.model + ") in " + seconds(found.ms), box);
  if (found.summary) element("p", (found.grade === "lead" ? "The search's own summary, not checked against any page: " : "") + found.summary, box);
  if (found.note) element("p", found.note, box);
  for (const source of found.sources) {
    const entry = element("div", "", box, "studio-source-link");
    entry.dataset.grade = source.grade;
    element("small", source.grade === "evidence" ? "Evidence · this app fetched the page and found these words on it" : "Lead only · the page opened, but this app did not find the quoted words on it. Read it yourself.", entry);
    if (source.quote) element("blockquote", "“" + source.quote + "”", entry);
    const link = element("a", source.title + " · " + source.site, entry);
    link.href = source.url; link.target = "_blank"; link.rel = "noopener noreferrer";
  }
  element("p", (found.unopened ? found.unopened + " cited " + (found.unopened === 1 ? "link" : "links") + " could not be opened and " + (found.unopened === 1 ? "is" : "are") + " not shown. " : "") + "Online results never change a finding or an approved fact.", box, "studio-source");
}
const place = (d, page) => (d?.type === "pdf" ? "Page " + page : d?.pages[page - 1]?.label || "Section " + page);
function quote(parent, text, part) {
  const box = element("blockquote", "", parent), at = text.toLowerCase().indexOf(String(part ?? "").toLowerCase());
  if (part && at >= 0) { box.append(text.slice(0, at)); element("mark", text.slice(at, at + part.length), box); box.append(text.slice(at + part.length)); }
  else box.textContent = text;
}
function meaningSection() {
  const check = checks.meaning;
  if (!full() || !check || check.state === "off") return;
  const box = element("section", "", view, "studio-opinion");
  box.id = "ai-meaning";
  element("h4", "AI findings · meaning and wording", box);
  element("p", "A model's judgement on wording, for a person to settle. It changes no rule finding.", box, "studio-source");
  if (check.state === "running") { const line = element("p", check.text + " · ", box); element("span", "0 s", line).dataset.since = check.since; return; }
  if (check.state === "failed") {
    element("p", "The meaning review did not finish: " + check.error + ". The rule findings are unaffected, and this check counts as not done.", box);
    button("Retry the meaning review", () => runMeaning(scanToken), box);
    return;
  }
  if (recheck) {
    const flat = (text) => text.replace(/\s+/g, " ").trim();
    const still = opinion.kept.some((item) => item.relation !== "agrees" && opinion.candidates.some((entry) => entry.id === item.statementId && entry.documentId === recheck.documentId && entry.text.includes(flat(recheck.text))));
    const note = element("p", still ? "Re-verified: OpenAI read the corrected sentence again and still reports it. It stays open." : "Re-verified: OpenAI read the corrected sentence again and no longer reports it. “" + recheck.text + "”", box, "studio-recheck");
    note.dataset.recheck = still ? "open" : "cleared";
    if (!still && !recheck.celebrated) { recheck.celebrated = true; celebrate(); }
  }
  const label = { contradicts: "possible contradiction", changes_meaning: "meaning may have changed" };
  const reports = opinion.kept.filter((entry) => entry.relation !== "agrees");
  for (const item of reports) {
    const statement = opinion.candidates.find((entry) => entry.id === item.statementId), passage = opinion.passages.find((entry) => entry.id === item.passageId), key = meaningKey(item);
    const d = documents.find((entry) => entry.id === statement.documentId), card = element("article", "", box), settled = reviewed.has(key);
    card.dataset.aiFinding = item.relation;
    card.dataset.settled = String(settled);
    element("small", "AI finding · " + label[item.relation] + " · " + (item.certain ? "clear from the two quotes" : "uncertain") + " · " + (settled ? "accepted as written by the reviewer" : "requires human review"), card).dataset.status = settled ? "verified" : item.certain ? "conflict" : "insufficient_evidence";
    element("p", statement.document + " · " + place(d, statement.page) + " · " + statement.why, card);
    quote(card, statement.text, item.statementQuote);
    element("small", "Approved source", card);
    quote(card, passage.text, item.approvedQuote);
    element("p", item.explanation, card);
    const row = element("div", "", card, "studio-actions");
    if (settled) { button("Reopen", () => { reviewed.delete(key); results(); }, row); continue; }
    const fix = rewrites.get(key);
    if (!fix) onlineEvidence(online.has(statement.text) ? card : row, statement.text);
    if (!fix) {
      button("Suggest a correction", async () => {
        state("reviewing", "OpenAI is rewording the sentence to match the approved source…");
        rewrites.set(key, await model("rewrite", { statement: statement.text, passage: passage.text }));
        results();
        state("approval", rewrites.get(key).rewrite ? "Review the suggested wording, then apply it." : "No safe rewording was produced. Edit the sentence yourself.");
      }, row);
      button("Accept as written", () => {
        reviewed.set(key, "accepted");
        reviewLog.push({ finding: { id: "ai_" + key, documentId: statement.documentId, excerpt: statement.text, source: "AI finding · meaning" }, decision: "accepted as written" });
        results();
      }, row);
      continue;
    }
    row.remove();
    element("del", statement.text, card);
    const proposed = element("ins", fix.rewrite || statement.text, card);
    const field = element("label", "Corrected wording", card), edit = element("textarea", "", field);
    edit.value = fix.rewrite || statement.text;
    edit.oninput = () => { proposed.textContent = edit.value; };
    element("p", fix.rewrite ? "Suggested by OpenAI (" + fix.model + "). It uses no figure that is not in the two sentences above. Applying it changes the working copy, then the rules and the meaning review run again." : "OpenAI's rewording was withheld because it " + fix.problem + ". Edit the sentence yourself.", card, "studio-source");
    const apply = element("div", "", card, "studio-actions");
    button("Apply and re-verify", async () => {
      const text = edit.value.replace(/\s+/g, " ").trim();
      if (!text || text === statement.text) throw Error("Change the wording before applying it.");
      const finding = { id: "ai_" + key, documentId: statement.documentId, page: statement.page, excerpt: statement.raw, source: "AI finding · meaning" };
      documents = await engine.applyFix({ documents, finding, replacementText: text });
      reviewLog.push({ finding, replacement: text, decision: "approved" });
      rewrites.delete(key);
      recheck = { documentId: statement.documentId, text };
      await scan();
    }, apply, true);
    button("Cancel", () => { rewrites.delete(key); results(); }, apply);
  }
  const agreeing = opinion.kept.length - reports.length;
  if (!reports.length) element("p", "OpenAI found no statement that changes or contradicts the approved meaning.", box);
  if (opinion.model && opinion.candidates.length) element("p", "OpenAI (" + opinion.model + ") read " + opinion.candidates.length + " statements in " + seconds(opinion.ms) + ". Highlighted words were found word for word in the documents by this app. " + (agreeing ? agreeing + " other " + (agreeing === 1 ? "statement restates" : "statements restate") + " the source. " : "") + (opinion.discarded.length ? opinion.discarded.length + (opinion.discarded.length === 1 ? " report was" : " reports were") + " discarded for a quote or figure that was not in the documents. " : "") + "A model can miss a change or report a harmless one.", box, "studio-source");
}
function visualSection() {
  const check = checks.visual, look = images.find((i) => i.id === visualReference);
  if (!full() || !check || check.state === "off" || !look) return;
  const box = element("section", "", view, "studio-opinion");
  box.id = "ai-visual";
  element("h4", "AI findings · visual comparison", box);
  element("p", "Each difference shows the two regions cut from your own files. A person decides whether it matters.", box, "studio-source");
  if (check.state === "running") { const line = element("p", check.text + " · ", box); element("span", "0 s", line).dataset.since = check.since; }
  for (const image of images.filter((i) => i.role === "content")) {
    if (image.compareError) {
      element("p", image.file.name + " was not compared: " + image.compareError + " This check counts as not done.", box);
      button("Retry the comparison", () => runVisual(scanToken, look, images.filter((i) => i.role === "content")), box);
      continue;
    }
    const v = image.comparison;
    if (!v) continue;
    element("p", image.file.name + " against " + look.file.name + " · " + by(v) + " in " + seconds(v.ms) + (v.tried?.length && !v.fallbackFor ? ", after " + v.tried.length + " busy " + (v.tried.length === 1 ? "model" : "models") : "") + (v.comparable ? "" : " · Gemini could not treat these as two versions of one design: " + v.notes), box, "studio-source");
    const pair = element("div", "", box, "studio-pair"), sheets = {};
    const ready = [["reference", look.file], ["candidate", image.file]].map(([side, file]) => new Promise((done) => {
      const figure = element("figure", "", pair), sheet = element("canvas", "", figure), picture = new Image();
      element("figcaption", (side === "reference" ? "Approved reference · " : "To check · ") + file.name, figure);
      sheet.setAttribute("role", "img");
      sheet.setAttribute("aria-label", (side === "reference" ? "Approved reference" : "Image to check") + " with numbered regions");
      picture.onload = () => {
        sheet.width = picture.naturalWidth; sheet.height = picture.naturalHeight;
        const ctx = sheet.getContext("2d");
        ctx.drawImage(picture, 0, 0);
        sheets[side] = { picture, width: sheet.width, height: sheet.height };
        v.differences.forEach((difference, index) => {
          const region = difference[side + "Box"];
          if (!region) return;
          const [y0, x0, y1, x1] = region.map((value, i) => (value / 1000) * (i % 2 ? sheet.width : sheet.height)), size = Math.max(18, sheet.width / 34);
          ctx.lineWidth = Math.max(3, sheet.width / 260); ctx.strokeStyle = "#ffd84d"; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
          ctx.fillStyle = "#ffd84d"; ctx.fillRect(x0, y0, size * 1.2, size * 1.2);
          ctx.fillStyle = "#1a1626"; ctx.font = "700 " + size + "px sans-serif"; ctx.textBaseline = "top"; ctx.fillText(String(index + 1), x0 + size * 0.3, y0 + size * 0.1);
        });
        URL.revokeObjectURL(picture.src);
        done();
      };
      picture.onerror = done;
      picture.src = URL.createObjectURL(file);
    }));
    v.differences.forEach((difference, index) => {
      const key = "v|" + image.id + "|" + index, settled = reviewed.has(key), card = element("article", "", box);
      card.dataset.aiFinding = "visual";
      card.dataset.settled = String(settled);
      element("small", "AI finding " + (index + 1) + " · " + difference.aspect + " · " + difference.severity + " · " + (difference.certain ? "plainly visible" : "uncertain") + " · " + (settled ? "accepted by the reviewer" : "requires human review"), card).dataset.status = settled ? "verified" : difference.certain ? "conflict" : "insufficient_evidence";
      const crops = element("div", "", card, "studio-crops");
      for (const side of ["reference", "candidate"]) {
        const cell = element("figure", "", crops), crop = element("canvas", "", cell);
        element("figcaption", (side === "reference" ? "Approved: " : "To check: ") + difference[side], cell);
        Promise.all(ready).then(() => {
          const region = difference[side + "Box"], sheet = sheets[side];
          if (!region || !sheet) { crop.replaceWith(Object.assign(document.createElement("p"), { textContent: "No region given for this image." })); return; }
          const pad = 12, y0 = Math.max(0, (region[0] / 1000) * sheet.height - pad), x0 = Math.max(0, (region[1] / 1000) * sheet.width - pad), y1 = Math.min(sheet.height, (region[2] / 1000) * sheet.height + pad), x1 = Math.min(sheet.width, (region[3] / 1000) * sheet.width + pad);
          crop.width = x1 - x0; crop.height = y1 - y0;
          const ctx = crop.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(sheet.picture, x0, y0, crop.width, crop.height, 0, 0, crop.width, crop.height);
          if (difference.aspect === "colour") {
            // Measured here from the pixels, not taken from the model.
            const data = ctx.getImageData(0, 0, crop.width, crop.height).data;
            let r = 0, g = 0, b = 0;
            for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
            const hex = "#" + [r, g, b].map((sum) => Math.round(sum / (data.length / 4)).toString(16).padStart(2, "0")).join("");
            element("span", "average colour measured in this browser · " + hex, cell, "studio-swatch").style.setProperty("--swatch", hex);
          }
        });
      }
      const row = element("div", "", card, "studio-actions");
      if (settled) button("Reopen", () => { reviewed.delete(key); results(); }, row);
      else button("Accept this difference", () => {
        reviewed.set(key, "accepted");
        reviewLog.push({ finding: { id: "ai_" + key, documentId: image.id, excerpt: difference.candidate, source: "AI finding · visual · " + image.file.name }, decision: "accepted" });
        results();
      }, row);
    });
    if (!v.differences.length && v.comparable) element("p", "No difference from the approved reference was reported.", box);
    if (v.differences.length) element("p", "An image cannot be corrected here. Replace the file and scan again, or accept each difference.", box, "studio-source");
  }
}
// Would this wording fix the finding? Apply it to a copy and let the engine scan the copy.
async function wordingPasses(f, text) {
  const open = (list) => list.filter((x) => x.documentId === f.documentId && ["conflict", "outdated"].includes(x.status)).length;
  const trial = await engine.applyFix({ documents: structuredClone(documents), finding: f, replacementText: text });
  const again = await engine.scan({ documents: trial, approvedFacts: facts, asOf });
  return open(again.findings) < open(result.findings) && again.findings.some((x) => x.documentId === f.documentId && x.factId === f.factId && x.status === "verified" && x.page === f.page);
}
function factLabel(fact){return [fact.scope.plan || fact.subject,fact.attribute,engine.describeFact(fact)].join(" · ")}
let factIndex = 0;
function footer(row = actions()) {
  button("Reset workspace",()=>{reset();setup()},row);
  button(
    "Review approved source",
    () => {
      verification = undefined;
      onboard();
    },
    row,
  );
}
function report(findings) {
  const items = full() ? openItems(findings) : null;
  return { ...(workspaceName.trim() ? { workspace: workspaceName.trim() } : {}), ...(brand.active() ? { brand: brand.report() } : {}), facts, result, reviewLog, question, verification, ...(items ? {
    readiness: { verdict: verdictOf(items)[1], readyToPublish: verdictOf(items)[0] === "ready", openItems: items.open, ruleFindings: items.rules.length, brandFindingsOpen: items.brand.length, aiMeaningFindingsOpen: items.meaning.length, aiVisualFindingsOpen: items.visual.length, notChecked: items.gaps, fallbackAnswers: items.fallbacks, approvedInformationChanged: reopened },
    models: { roles: caps, geminiReadings: [...readings].map(([documentId, r]) => ({ documentId, model: r.model, ms: r.ms, claims: r.claims, dropped: r.dropped })), openaiMeaningReview: opinion && { model: opinion.model, statementsRead: opinion.candidates.length, findings: opinion.kept.map((item) => ({ ...item, reviewerDecision: reviewed.get(meaningKey(item)) ?? "open" })), discarded: opinion.discarded }, geminiVisualComparisons: images.filter((i) => i.comparison).map((i) => ({ image: i.file.name, reference: images.find((x) => x.id === i.comparedWith)?.file.name, model: i.comparison.model, differences: i.comparison.differences.map((d, index) => ({ ...d, reviewerDecision: reviewed.get("v|" + i.id + "|" + index) ?? "open" })) })), slideDecks: [...decks].map(([documentId, d]) => ({ documentId, slides: d.slides, picturesNotAnalysed: d.pictures })), openaiExplanations: [...notes].map(([findingId, n]) => ({ findingId, ...n })), openaiReply: draft },
  } : {}) };
}
// All findings, only the factual ones, or only the brand ones. Shown only when a brand is in use.
function brandTabs(findings) {
  if (!brand.active()) { findingsFilter = "all"; return "all"; }
  const total = openItems(findings), brandN = total.brand.length, bar = element("div", "", view, "filter-tabs");
  bar.setAttribute("role", "tablist"); bar.setAttribute("aria-label", "Findings to show");
  for (const [key, text, n] of [["all", "All findings", total.open], ["content", "Content accuracy", total.open - brandN], ["brand", "Brand consistency", brandN]]) {
    const tab = element("button", text + " · " + n, bar); tab.type = "button"; tab.setAttribute("role", "tab"); tab.dataset.filter = key;
    tab.setAttribute("aria-selected", String(findingsFilter === key));
    tab.onclick = () => { findingsFilter = key; results(); };
  }
  return findingsFilter;
}
function results() { drawResults(); changes(); }
function drawResults() {
  show("results", "Findings");
  clear();
  const findings = result.findings,
    issues = findings.filter((f) =>
      ["conflict", "outdated"].includes(f.status),
    );
  if (full()) settle(openItems(findings));
  else {
    const fresh = lastSettle !== "s|" + issues.length;
    lastSettle = "s|" + issues.length;
    state(
      issues.length ? "conflict" : "idle",
      issues.length
        ? issues.length + " findings need review."
        : "Scan complete. Inspect the evidence or verify an answer.",
      fresh ? undefined : issues.length ? "concerned" : "idle",
    );
  }
  roles();
  if (full()) readiness(openItems(findings));
  const filter = brandTabs(findings);
  if (filter !== "content" && brand.active()) brand.review(view, redraw);
  if (filter === "brand") {
    const row = actions();
    button("Export report", () => download("preflight-report.json", JSON.stringify(report(findings), null, 2), "application/json"), row);
    footer(row);
    return;
  }
  if (!source) {
    // Images only: there is no text source, so the screen is the visual comparison and nothing else.
    visualSection();
    const row = actions();
    button("Export report", () => download("preflight-report.json", JSON.stringify(report(findings), null, 2), "application/json"), row);
    footer(row);
    return;
  }
  element("h3", "Content impact map");
  let activeFact = facts[0];
  if (facts.length > 1) {
    const label = element("label", "Inspect approved fact");
    const choice = element("select", "", label);
    element("option", "All " + facts.length + " approved facts", choice).value = "all";
    facts.forEach((fact, index) => {element("option", factLabel(fact), choice).value = index;});
    choice.value = factIndex === "all" ? "all" : String(Math.min(factIndex, facts.length - 1));
    activeFact = factIndex === "all" ? undefined : facts[Number(choice.value)];
    choice.onchange = () => {factIndex = choice.value === "all" ? "all" : Number(choice.value);selected = null;results();};
  }
  const every = facts.length > 1 && !activeFact;
  if (facts.length) element("div", every ? "All " + facts.length + " approved facts · " + (documents.find((d) => d.id === source)?.name ?? "") : activeFact ? factLabel(activeFact) : "", view, "impact-root");
  else element("p", "The approved source holds no price, date, time, feature, limit or response-time fact, so the rules had nothing to verify. No document below has been checked by a rule.", view, "studio-intro");
  const growth=facts.find(isGrowth);
  if(growth){
    const label=element("label","Growth monthly price (USD)"),price=element("input","",label);
    price.type="number";price.min="0";price.step="0.01";price.required=true;price.value=growth.value;
    if(!engine.evidenceSupports(growth))element("p","Reviewer-approved change awaiting source correction");
    button("Update price and re-scan",async()=>{
      if(!price.reportValidity())return;
      const before=new Map(findings.map(f=>[f.id,f.status]));
      const original=engine.extractApprovedFacts(documents.find(d=>d.id===source),{asOf}).find(f=>f.id===growth.id);
      factIndex=facts.indexOf(growth);
      facts[factIndex]=engine.createFact({...growth,value:price.valueAsNumber,evidence:original?.value===price.valueAsNumber ? original.evidence : null});
      approvedChanged("an approved fact");
      await scan(before);
    });
  }
  const associated = every ? findings : findings.filter(f=>f.factId===activeFact?.id || !f.factId);
  const branches = element("div", "", view, "impact-branches");
  for (const d of documents) {
    const list = associated.filter((f) => f.documentId === d.id).sort((a,b)=>severity.indexOf(a.status)-severity.indexOf(b.status)),
      statuses = result.documentStatuses;
    const entry = Array.isArray(statuses)
      ? statuses.find((s) => s.documentId === d.id)
      : statuses?.[d.id];
    if (facts.length > 1 && !list.length && d.id !== source) continue;
    const status = (facts.length > 1 && !every ? list[0]?.status : undefined) ??
      entry?.status ??
      (typeof entry === "string" ? entry : list[0]?.status) ??
      "No status supplied";
    const statusText = facts.length ? status.replaceAll("_", " ") : d.id === source ? "approved source" : "no rule applies";
    const b = button(
      shown(d),
      () => {
        selected = d.id;
        results();
      },
      branches,
    );
    element("small", statusText, b).dataset.status = status;
    b.setAttribute("aria-pressed", String(selected === d.id));
    thumbnail(d, b);
  }
  sameValueOtherSubject(findings);
  if (selected) {
    const d = documents.find((d) => d.id === selected);
    element("h3", shown(d));
    state("evidence", "Inspect the source and approved excerpts.");
    const list = associated.filter((f) => f.documentId === selected).sort((a,b)=>severity.indexOf(a.status)-severity.indexOf(b.status));
    if (!list.length) {
      element("p", "No finding supplied for this document.");
      preview(d);
    }
    const drawn = new Set();
    for (const f of list) {
      element(
        "small",
        f.status.replaceAll("_", " ") +
          (" · " + f.location),
      ).dataset.status = f.status;
      // Draw each PDF page once; later findings on the same page show their highlighted text only.
      preview(d, f.excerpt, f.page, !drawn.has(f.page));
      drawn.add(f.page);
      element("small", "Source evidence");
      element("blockquote", f.excerpt || "No excerpt supplied");
      element("small", "Approved source excerpt");
      element("blockquote", f.approvedExcerpt || "No excerpt supplied");
      element("p", f.reason);
      if (full() && f.excerpt && ["conflict", "outdated", "insufficient_evidence"].includes(f.status)) onlineEvidence(view, f.excerpt);
      const note = notes.get(f.id);
      let useWording = null;
      if (has("openai") && ["conflict", "outdated", "insufficient_evidence"].includes(f.status)) {
        if (!note) button("Explain in plain words", async () => {
          state("reviewing", "OpenAI is explaining the engine's finding…");
          const reply = await model("explain", { finding: { status: f.status, excerpt: f.excerpt, approvedExcerpt: f.approvedExcerpt, reason: f.reason, claimValue: String(f.claimValue ?? ""), approvedValue: String(f.approvedValue ?? ""), proposedCorrection: ["conflict", "outdated"].includes(f.status) ? f.proposedCorrection : null } });
          if (reply.rewrite && f.proposedCorrection && reply.rewrite !== f.proposedCorrection) {
            state("inspect", "The engine is checking OpenAI's wording against the approved fact…");
            reply.rewritePasses = await wordingPasses(f, reply.rewrite).catch(() => false);
          } else reply.rewrite = null;
          notes.set(f.id, reply);
          results();
          state("evidence", "Explanation added. The finding itself is unchanged.");
        });
        else {
          const box = element("section", "", view, "studio-note");
          element("small", "Plain-language explanation · OpenAI (" + note.model + ") · the finding above is the engine's", box);
          element("p", note.explanation || "OpenAI's explanation was withheld because it " + note.problem + ".", box);
          if (note.rewrite && note.rewritePasses) {
            element("small", "Suggested wording · scanned by the engine on a copy: it states the approved value", box);
            element("blockquote", note.rewrite, box);
            useWording = element("button", "Use this wording", box);
            useWording.type = "button";
          } else if (note.rewrite) element("p", "OpenAI also suggested a rewording. It is not offered, because the engine did not find the approved value in it.", box);
        }
      }
      if (f.proposedCorrection && ["conflict", "outdated"].includes(f.status)) {
        element("del", f.excerpt);
        const proposed = element("ins", f.proposedCorrection);
        const l = element("label", "Replacement text"),
          edit = element("textarea", "", l);
        edit.value = f.proposedCorrection;
        if (useWording) useWording.onclick = () => {
          edit.value = note.rewrite;
          proposed.textContent = note.rewrite;
          state("approval", "Wording from OpenAI, checked by the engine. Review it before approving.");
        };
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
            if(f.documentId===source){
              const extracted=engine.extractApprovedFacts(documents.find(d=>d.id===source),{asOf});
              facts=facts.map(fact=>extracted.find(e=>e.id===fact.id && e.value===fact.value) ?? fact);
              approvedChanged("the approved source document");
            }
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
  meaningSection();
  visualSection();
  // Ask Pip: the same grounded answer check as before, with Pip as the avatar. Answers come only from approved facts.
  const askHead = element("div", "", view, "ask-head");
  askHead.id = "ask-pip";
  extraPip(askHead, "ask-pip", { state: "idle", size: "100%", interactive: false });
  const askWords = element("div", "", askHead);
  element("p", "Ask Pip", askWords, "ask-title");
  element("p", "Answers come only from approved facts, with the source shown. When the facts do not cover a question, Pip says so.", askWords, "studio-source");
  const label = element("label", "Verify an answer"),
    q = element("input", "", label);
  q.onfocus = () => pose("curious", q);
  q.onblur = settlePose;
  q.placeholder = "Ask about an approved fact";
  q.value = question;
  q.oninput = () => {
    question = q.value;
    verification = undefined;
    draft = suggestion = null; modelProblem = "";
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
        approvedFacts: facts, asOf,
      });
      // Resolve an unambiguous event-time paraphrase only when the original
      // question abstains. The engine still decides the answer and citations.
      const eventQuestion=/^when does (?:the )?(.+?) (begin|start|end)\??$/i.exec(question.trim());
      if(verification.status==="insufficient_evidence" && eventQuestion){
        const subject=eventQuestion[1].toLowerCase(),kind=eventQuestion[2].toLowerCase()==="end"?"end":"start";
        const matches=facts.filter(f=>f.subject.toLowerCase()===subject);
        if(matches.some(f=>f.key==="time:"+kind) && !matches.some(f=>f.category==="date")){
          verification=await engine.verifyAnswer({question:"What time does "+eventQuestion[1]+" "+kind+"?",documents,approvedFacts:facts,asOf});
        }
      }
      draft = suggestion = null; modelProblem = "";
      if (has("openai")) try {
        if (verification.status === "insufficient_evidence") {
          // The engine abstained. OpenAI may suggest the nearest question the engine can check; the person chooses whether to ask it.
          state("reviewing", "The engine abstained. OpenAI is looking for the approved fact you may mean…");
          const reply = await model("route", { question, facts: factList() });
          if (reply.route && reply.route.question.toLowerCase() !== question.trim().toLowerCase()) {
            const check = await engine.verifyAnswer({ question: reply.route.question, documents, approvedFacts: facts, asOf });
            if (check.status !== "insufficient_evidence") suggestion = { ...reply.route, model: reply.model };
          }
        } else if (verification.status === "verified" && verification.answer) {
          state("reviewing", "OpenAI is wording a reply from the verified answer…");
          const cited = (verification.citations ?? []).map((c) => ({ role: c.role, document: documents.find((d) => d.id === c.documentId)?.name ?? "", excerpt: value(c.excerpt ?? c) }));
          const reply = await model("draft", { question, verification: { answer: verification.answer, status: verification.status, citations: cited } });
          state("inspect", "The engine is checking every figure in OpenAI's reply…");
          const check = await engine.checkDraftAnswer({ question, documents, approvedFacts: facts, asOf, draft: reply.answer });
          draft = { ...reply, supported: check.supported, problems: check.problems };
        }
      } catch (error) { modelProblem = "OpenAI could not help this time (" + error.message + "). The engine's result below is unaffected."; }
      results();
    },
    view,
    true,
  );
  if (verification) {
    state(
      verification.status,
      "Answer verification · " + verification.status.replaceAll("_", " "),
      // A verified answer is a small yes, not the celebration kept for a clean readiness verdict.
      { verified: "positive" }[verification.status],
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
          c.role, shown(doc), c.workingCopy ? "Corrected working copy" : "",
          doc?.type==="pdf" ? "Page "+c.page : doc?.pages[c.page-1]?.label || "Section "+c.page,
          value(c.excerpt ?? c),
        ]
          .filter(Boolean)
          .join(" · "),
        answer,
      );
    }
    if (draft) {
      const box = element("section", "", answer, "studio-note");
      element("small", "Reply wording · OpenAI (" + draft.model + ")", box);
      if (draft.supported) {
        element("p", draft.answer, box);
        element("p", "The engine checked this wording: every price, date and number in it is in the verified answer above.", box, "studio-source");
      } else {
        element("p", "A reply drafted by OpenAI was withheld. " + draft.problems.join(" "), box);
      }
    }
    if (suggestion) {
      const box = element("section", "", answer, "studio-note");
      element("small", "Closest question the engine can check · suggested by OpenAI (" + suggestion.model + ")", box);
      element("p", "The engine did not answer the question as you wrote it. If this is what you meant, ask it and the engine will verify it:", box);
      button(suggestion.question, async () => {
        question = suggestion.question;
        verification = await engine.verifyAnswer({ question, documents, approvedFacts: facts, asOf });
        draft = suggestion = null;
        results();
      }, box);
    }
    if (modelProblem) element("p", modelProblem, answer, "studio-source");
  }
  const row = actions();
  button(
    "Export report",
    () =>
      download(
        "preflight-report.json",
        JSON.stringify(report(findings), null, 2),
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
      () => save(engine.exportDocument(d)),
      row,
    );
  }
  for(const doc of documents.filter(d=>d.revision>0))button("Download correction list · "+doc.name,()=>save(engine.exportCorrections(doc)),row);
  footer(row);
}
function save(file){download(file.filename,file.content,file.mimeType)}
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
    const want = link.dataset.workspace;
    const demo = want === "posters" ? posters : want === "sample" ? sample : null;
    capabilities().then(async () => {
      await mountPip();
      if (demo && (documents.length || images.length) && mode !== want) run(demo);
      else if (result) results();
      else if (documents.length || images.length) (screen === "onboard" ? onboard : setup)();
      else if (demo) { setup(); run(demo); }
      else if (full() && !introSeen()) welcome();
      else setup();
    });
  },
  true,
);
// Navigation only moves between screens that exist; it never clears the audit in progress.
// ---- Brand guidelines: the workspace gives the brand module what it already has --------------------
const textOf = async (file) => {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const docs = await (await api()).ingest([file]);
    return docs.flatMap((d) => pages(d).map(pageText)).join("\n\n");
  }
  return await file.text();
};
const kindOf = (d) => (decks.has(d.id) ? "deck" : /\.pdf$/i.test(originals.get(d.id)?.name ?? d.name) ? "pdf" : /\.html?$/i.test(originals.get(d.id)?.name ?? d.name) ? "html" : "text");
const isContent = (d) => d.id !== source && !references.has(d.id) && ["ok", "partial"].includes(d.ingestion.status);
const brand = createBrand({
  dialog, element, button, show, clear, state, pose, quote, run, reviewed,
  settle: () => settlePose(), view: () => view, full, has, base64, caps: () => caps, model, fileText: textOf, refresh: (token) => refresh(token), token: () => scanToken,
  error: (message) => { errorBox.textContent = message; },
  contentImages: () => images.filter((i) => i.role === "content"),
  contentDocs: () => documents.filter(isContent).map((d) => ({ id: d.id, name: shown(d), kind: kindOf(d) })).filter((d) => !readings.has(d.id)),
  contentPassages: () => documents.filter(isContent).flatMap((d) => {
    // Text Gemini read out of an image belongs to that image, so a finding shows the picture.
    const image = images.find((i) => i.docId === d.id);
    return sentences(d).filter((entry) => entry.text.length >= 3 && entry.text.length <= 500).map((entry) => image
      ? { documentId: image.id, imageId: image.id, fromImage: true, document: image.file.name, place: "Text read from the image", text: entry.text }
      : { documentId: d.id, document: shown(d), place: place(d, entry.page), text: entry.text });
  }),
  logReview: (f) => reviewLog.push({ finding: { id: "brand_" + f.key, documentId: f.imageId ?? f.documentId, excerpt: f.observed, source: "Brand finding · " + f.title + " · " + f.document }, decision: "accepted" }),
  touchReview: () => {},
  brandChosen: () => { brand.forget(); if (result) brandDirty = true; syncNav(); },
  brandChanged: (was, now) => {
    const withdrawn = [...reviewed.keys()].filter((key) => key.startsWith("b|"));
    for (const key of withdrawn) reviewed.delete(key);
    reopened = { what: "the brand guidelines (revision " + was + " → " + now + ")", decisions: (reopened?.decisions ?? 0) + withdrawn.length };
    brand.forget(); if (result) brandDirty = true; syncNav();
  },
  // Replace one asset with a corrected file, then check everything again. The original is never edited.
  replaceAsset: async (f, file) => {
    const before = new Map((result?.findings ?? []).map((x) => [x.id, x.status]));
    brandBefore = brand.open().length;
    if (f.imageId) { brand.forgetImage(f.imageId); removeImage(f.imageId); } else removeDoc(f.documentId);
    await receive([file], "content", false);
    await scan(before);
  },
});
const NAV = {
  audit: () => setup(),
  brand: () => brand.screen(),
  sources: () => onboard(true),
  findings: () => { if (brandDirty && result) { brandDirty = false; brand.clear(); void brand.runChecks(scanToken); } results(); },
  ask: () => { results(); const head = view.querySelector("#ask-pip"); head?.scrollIntoView({ block: "start" }); view.querySelector("#ask-pip ~ label input")?.focus({ preventScroll: true }); },
};
const drawer = (open) => { if (open) dialog.dataset.nav = "open"; else delete dialog.dataset.nav; dialog.querySelector("#nav-toggle").setAttribute("aria-expanded", String(open)); };
for (const item of dialog.querySelectorAll("[data-nav]")) item.onclick = () => { if (busy || item.disabled) return; drawer(false); NAV[item.dataset.nav](); };
dialog.querySelector("#nav-toggle").onclick = () => drawer(dialog.dataset.nav !== "open");
dialog.querySelector(".app-main").addEventListener("click", (e) => { if (dialog.dataset.nav === "open" && !e.target.closest("#nav-toggle")) drawer(false); });
dialog.querySelector("#replay-intro").onclick = () => {
  if (busy) return;
  drawer(false);
  if (full()) welcome();
  else { setup(); state("idle", "The guided introduction needs the local app. Start it with npm start."); }
};
const collapse = dialog.querySelector("#side-collapse");
const collapsed = (on) => { if (on) dialog.dataset.side = "collapsed"; else delete dialog.dataset.side; collapse.setAttribute("aria-expanded", String(!on)); collapse.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); try { localStorage.setItem(scopeKey("preflight.sidebar"), on ? "collapsed" : "open"); } catch { /* not remembered */ } };
collapse.onclick = () => collapsed(dialog.dataset.side !== "collapsed");
try { if (localStorage.getItem(scopeKey("preflight.sidebar")) === "collapsed") collapsed(true); } catch { /* default: expanded */ }
// On the app page (a server is present) the workspace is the page: it opens by itself, and "Home" returns to the website.
const appPage = /\/app(\.html)?$/.test(location.pathname);
dialog.querySelector("#close-studio").onclick = () => { if (document.body.dataset.app) location.assign("/"); else dialog.close(); };
if (auth.user) {
  const email = auth.user.email || "your account";
  dialog.querySelector("#account").hidden = false;
  dialog.querySelector("#account-email").textContent = email;
  dialog.querySelector("#account-initial").textContent = email[0].toUpperCase();
  const out = dialog.querySelector("#signout");
  out.hidden = false; out.onclick = () => { out.disabled = true; signOut(); };
}
if (appPage) capabilities().then((c) => {
  if (!("gemini" in c)) return;
  document.body.dataset.app = "1";
  dialog.querySelector("#close-studio").textContent = "Home";
  document.querySelector("[data-workspace=upload]")?.click();
});
dialog.addEventListener("pointermove", (e) => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    dialog.style.setProperty(
      "--tilt",
      (e.clientX / innerWidth - 0.5) * 16 + "deg",
    );
});
