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
let caps, opinion = null, draft = null, suggestion = null, modelProblem = "", visualCheck = null;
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
  const response = await fetch("api/" + name, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || "The model request failed (" + response.status + ").");
  return data;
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
    element("small", detail, item);
  };
  chip("role-gemini", "Gemini", "sees: reads and compares images", has("gemini") ? caps.gemini.model : "off · " + (caps.gemini?.problem || "not configured"), has("gemini"));
  chip("role-engine", "Preflight engine", "verifies facts by fixed rules", "no model · runs in this browser", true);
  chip("role-openai", "OpenAI", "judges meaning, for a person to review", has("openai") ? caps.openai.model : "off · " + (caps.openai?.problem || "not configured"), has("openai"));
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
  opinion = draft = suggestion = visualCheck = null; modelProblem = "";
  readings.clear(); notes.clear();
  originals.clear();
  for (const task of pdfCache.values()) void task.destroy();
  pdfCache.clear();
}
function actions() {
  return element("div", "", view, "studio-actions");
}
function setup() {
  clear();
  state("idle", "Choose documents to compare.");
  roles();
  element("h3", "Start a review");
  const drop = element(
      "label",
      has("gemini") ? "Drop PDF, HTML, plain-text or image files here" : "Drop PDF, HTML or plain-text files here",
      view,
      "drop",
    ),
    input = element("input", "", drop);
  input.type = "file";
  input.multiple = true;
  input.accept = ".pdf,.html,.htm,.txt,text/plain,text/html,application/pdf" + (has("gemini") ? ",.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" : "");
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
  element("h3", "Or open a demonstration");
  const demos = element("div", "", view, "studio-demos");
  const poster = button("Event Poster Challenge", posters, demos);
  element("small", "Four event posters and one approved brief. Two posters give the wrong time.", poster);
  const audit = button("Enterprise Content Audit", sample, demos);
  element("small", "Seven sales and support documents checked against an approved fact sheet, with a live price change.", audit);
  if (has("gemini")) {
    const photo = button("Poster Photos", photos, demos);
    element("small", "The same four posters as pictures. Gemini reads them; the engine checks what it read against the brief.", photo);
    const look = button("Visual Reference Check", sampleVisuals, demos);
    element("small", "An approved banner and a new version with the same wording. Gemini reports what changed in the look.", look);
    element("h3", "Or check your own image against an approved reference");
    const form = element("div", "", view, "studio-visual");
    const pick = (text) => { const label = element("label", text, form), input = element("input", "", label); input.type = "file"; input.accept = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"; return input; };
    const reference = pick("Approved reference image"), candidate = pick("Image to check");
    button("Compare with Gemini", () => compareVisuals(reference.files[0], candidate.files[0]), form, true);
  }
}
// Visual reference check: Gemini looks at an approved image and a new version and reports what differs.
// No rule can do this. Every difference is shown with the two regions cut from the real images,
// and every one is left for a person to decide.
async function compareVisuals(reference, candidate) {
  if (!reference || !candidate) throw Error("Choose the approved reference image and the image to check.");
  state("reading", "Gemini is comparing the new version with the approved reference…");
  const image = async (file) => ({ mimeType: file.type || "image/png", dataBase64: await base64(file) });
  const reply = await model("compare", { reference: await image(reference), candidate: await image(candidate) });
  reset();
  mode = "visual";
  visualCheck = { reference, candidate, ...reply };
  visual();
}
async function sampleVisuals() {
  const load = async (name) => {
    const response = await fetch("samples/visual/" + name);
    if (!response.ok) throw Error("The sample image " + name + " is missing.");
    return new File([await response.blob()], name, { type: "image/png" });
  };
  await compareVisuals(await load("approved-reference.png"), await load("new-version.png"));
}
function visual() {
  clear();
  const v = visualCheck, n = v.differences.length;
  state(!v.comparable ? "insufficient_evidence" : n ? "approval" : "idle", !v.comparable ? "Gemini could not treat these as two versions of one design." : n ? n + " visual " + (n === 1 ? "difference" : "differences") + " for a person to review." : "Gemini saw no difference from the approved reference.");
  roles();
  element("h3", "Visual reference check");
  element("p", "AI findings from Gemini (" + v.model + ") in " + seconds(v.ms) + ". The engine's rules read text only and cannot compare pictures, so nothing here is a verified finding. Each item shows the two regions cut from your own images; a person decides whether it matters.", view, "studio-source");
  const pair = element("div", "", view, "studio-pair"), boxes = { reference: [], candidate: [] };
  const sheets = {};
  const ready = ["reference", "candidate"].map((side) => new Promise((done) => {
    const figure = element("figure", "", pair), sheet = element("canvas", "", figure), picture = new Image();
    element("figcaption", (side === "reference" ? "Approved reference · " : "New version · ") + v[side].name, figure);
    sheet.setAttribute("role", "img");
    sheet.setAttribute("aria-label", side === "reference" ? "Approved reference image with numbered regions" : "New version with numbered regions");
    picture.onload = () => {
      sheet.width = picture.naturalWidth; sheet.height = picture.naturalHeight;
      const ctx = sheet.getContext("2d");
      ctx.drawImage(picture, 0, 0);
      sheets[side] = { picture, width: sheet.width, height: sheet.height };
      v.differences.forEach((difference, index) => {
        const box = difference[side + "Box"];
        if (!box) return;
        const [y0, x0, y1, x1] = box.map((value, i) => (value / 1000) * (i % 2 ? sheet.width : sheet.height));
        ctx.lineWidth = Math.max(3, sheet.width / 260); ctx.strokeStyle = "#ffd84d"; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        const size = Math.max(18, sheet.width / 34);
        ctx.fillStyle = "#ffd84d"; ctx.fillRect(x0, y0, size * 1.2, size * 1.2);
        ctx.fillStyle = "#1a1626"; ctx.font = "700 " + size + "px sans-serif"; ctx.textBaseline = "top"; ctx.fillText(String(index + 1), x0 + size * 0.3, y0 + size * 0.1);
      });
      URL.revokeObjectURL(picture.src);
      done();
    };
    picture.onerror = done;
    picture.src = URL.createObjectURL(v[side]);
  }));
  if (!v.comparable) element("p", v.notes || "The two images do not look like versions of the same design.");
  const list = element("div", "", view, "studio-opinion");
  v.differences.forEach((difference, index) => {
    const card = element("article", "", list);
    card.dataset.aiFinding = "visual";
    element("small", "AI finding " + (index + 1) + " · " + difference.aspect + " · " + difference.severity + " · " + (difference.certain ? "plainly visible" : "uncertain") + " · requires human review", card).dataset.status = difference.certain ? "conflict" : "insufficient_evidence";
    const crops = element("div", "", card, "studio-crops");
    for (const side of ["reference", "candidate"]) {
      const cell = element("figure", "", crops), crop = element("canvas", "", cell);
      element("figcaption", (side === "reference" ? "Approved: " : "New version: ") + difference[side], cell);
      Promise.all(ready).then(() => {
        const box = difference[side + "Box"], sheet = sheets[side];
        if (!box || !sheet) { crop.replaceWith(Object.assign(document.createElement("p"), { textContent: "No region given for this image." })); return; }
        const pad = 12, y0 = Math.max(0, (box[0] / 1000) * sheet.height - pad), x0 = Math.max(0, (box[1] / 1000) * sheet.width - pad), y1 = Math.min(sheet.height, (box[2] / 1000) * sheet.height + pad), x1 = Math.min(sheet.width, (box[3] / 1000) * sheet.width + pad);
        crop.width = x1 - x0; crop.height = y1 - y0;
        const ctx = crop.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(sheet.picture, x0, y0, crop.width, crop.height, 0, 0, crop.width, crop.height);
        if (difference.aspect === "colour") {
          // Measured here from the pixels, not taken from the model.
          const data = ctx.getImageData(0, 0, crop.width, crop.height).data;
          let r = 0, g = 0, b = 0;
          for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
          const count = data.length / 4, hex = "#" + [r, g, b].map((sum) => Math.round(sum / count).toString(16).padStart(2, "0")).join("");
          const swatch = element("span", "average colour measured in this browser · " + hex, cell, "studio-swatch");
          swatch.style.setProperty("--swatch", hex);
        }
      });
    }
  });
  if (v.matches.length) {
    const same = element("details");
    element("summary", "What Gemini says is the same in both (" + v.matches.length + ")", same);
    for (const match of v.matches) element("p", match, same);
  }
  if (v.dropped.length) element("p", v.dropped.length + (v.dropped.length === 1 ? " reported difference was" : " reported differences were") + " discarded because it did not describe both images.", view, "studio-source");
  const row = actions();
  button("Export report", () => download("preflight-visual-check.json", JSON.stringify({ reference: v.reference.name, candidate: v.candidate.name, model: v.model, comparable: v.comparable, differences: v.differences, matches: v.matches, notes: v.notes, status: "AI findings · each requires human review" }, null, 2), "application/json"), row);
  button("Reset workspace", () => { reset(); setup(); }, row);
}
// The four posters as images. Gemini transcribes each one; the engine then checks the text exactly as it checks any document.
async function photos() {
  const engine = await api();
  const brief = engine.getPosterFiles().find((file) => !/\.pdf$/i.test(file.name));
  const names = engine.getPosterFiles().filter((file) => /\.pdf$/i.test(file.name)).map((file) => file.name.replace(/\.pdf$/i, ".png"));
  const images = await Promise.all(names.map(async (name) => {
    const response = await fetch("samples/poster-images/" + name);
    if (!response.ok) throw Error("The sample image " + name + " is missing.");
    return new File([await response.blob()], name, { type: "image/png" });
  }));
  reset();
  await receive([new File([brief.data], brief.name, { type: brief.type }), ...images]);
  mode = "photos";
  asOf = engine.POSTER_AS_OF;
  const approved = documents.find((d) => d.name === brief.name);
  if (approved) {
    source = approved.id;
    facts = engine.extractApprovedFacts(approved, { asOf });
    factIndex = "all";
    onboard();
    if (documents.length > 1) state("idle", "Gemini read " + readings.size + " of " + images.length + " images. Check the text it read, then scan.");
  }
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
async function receive(files) {
  if (!files.length) return;
  if (!documents.length) { mode = "upload"; factIndex = "all"; }
  state("receive", "Extracting documents…");
  const engine = await api(),
    accepted = [],
    failures = [];
  const images = files.filter(isImage);
  let read = 0;
  if (images.length && has("gemini")) state("reading", "Gemini is reading " + images.length + (images.length === 1 ? " image…" : " images…"));
  // Images go to Gemini, several at once; every other file is read by the engine in this browser.
  const jobs = files.map(async (file) => {
    if (!isImage(file)) {
      const docs = await engine.ingest([file]);
      if (!docs.length) throw Error("No document extracted");
      return docs;
    }
    if (!has("gemini")) throw Error("an image needs the Gemini reader, which is not configured. Start the app with npm start and a key in .env.local.");
    const doc = await readWithGemini(file);
    state("reading", "Gemini has read " + ++read + " of " + images.length + (images.length === 1 ? " image" : " images") + "…");
    return [doc];
  });
  const settled = await Promise.allSettled(jobs);
  files.forEach((file, index) => {
    const outcome = settled[index];
    if (outcome.status === "rejected") return failures.push(file.name + " — " + outcome.reason.message);
    for (const d of outcome.value) {
      if (!documents.some((x) => x.id === d.id)) {
        documents.push(d);
        originals.set(d.id, file);
        accepted.push(d);
      }
    }
  });
  if (documents.length) onboard();
  else setup();
  errorBox.textContent = failures.join("\n");
  if (documents.length && !accepted.length)
    state("idle", "Review ingestion errors or choose another document.");
  if (accepted.length)
    state("idle", "Documents received. Choose the authoritative source.");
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
    label.textContent = "Original " + (isImage(file) ? "image" : "scan") + " · text below read by Gemini (" + reading.model + ")";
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
function onboard() {
  result = verification = undefined;
  clear();
  state("idle", "Review the source and its approved facts before scanning.");
  roles();
  if (mode === "photos") element("p", "Poster Photos · the four fictional Halcyon Systems posters as pictures. Gemini read the text; the engine has not judged anything yet.", view, "studio-intro");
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
      d.name + (n ? " · " + n + (d.type === "pdf" ? " page" : " section") + (n === 1 ? "" : "s") : ""),
      select,
    );
    opt.value = d.id; opt.disabled = !["ok","partial"].includes(d.ingestion.status);
  }
  select.value = source;
  select.onchange = () => {
    source = select.value;
    facts = source ? engine.extractApprovedFacts(documents.find(d=>d.id===source),{asOf}) : [];
    factIndex=mode==="sample"?0:"all";changed=[];onboard();
  };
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
    if (facts.length || has("openai")) button("Scan documents", scan, view, true);
  }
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
  const pictures = documents.filter((d) => readings.has(d.id) && isImage(originals.get(d.id)));
  if (pictures.length) {
    const wall = element("div", "", view, "studio-wall");
    for (const d of pictures) {
      const figure = element("figure", "", wall), slot = element("span", "", figure, "studio-thumb"), picture = element("img", "", slot);
      picture.alt = "";
      picture.src = URL.createObjectURL(originals.get(d.id));
      picture.onload = () => URL.revokeObjectURL(picture.src);
      element("figcaption", originals.get(d.id).name + " · read by Gemini in " + seconds(readings.get(d.id).ms), figure);
    }
  }
  button("Add documents", setup);
  for (const doc of documents) {
    const detail = element("details");
    element("summary", doc.name+" · "+doc.ingestion.status.replaceAll("_"," "), detail);
    element("p",doc.ingestion.message,detail);
    const reading = readings.get(doc.id);
    if (reading) {
      detail.open = true;
      element("p", "Read by Gemini (" + reading.model + ") in " + seconds(reading.ms) + ". Gemini only transcribes: whether any of this is correct is decided by the engine when you scan.", detail, "studio-source");
      if (reading.claims.length) {
        element("small", "Claims Gemini pointed out, each quoted from its own transcription", detail);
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
  state("inspect", "Comparing approved claims…");
  verification = undefined;
  result = undefined;
  const data = await (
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
  changed=before ? data.findings.filter(f=>before.get(f.id)!==f.status) : [];
  opinion = draft = suggestion = null; modelProblem = ""; notes.clear();
  result = data;
  selected = null;
  results();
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
const sentences = (d) => pages(d).flatMap((page) => pageText(page).split(/(?<=[.!?])\s+|\n+/)).map((text) => text.replace(/\s+/g, " ").trim());
// The approved source, sentence by sentence: what OpenAI is allowed to compare against and quote from.
function passageList() {
  const d = documents.find((d) => d.id === source);
  return d ? sentences(d).filter((text) => text.split(" ").length >= 4 && text.length <= 500).slice(0, 150).map((text, index) => ({ id: "p" + (index + 1), text })) : [];
}
// Statements whose meaning no rule has judged. The rules compare exact values, so a sentence they
// verified can still be worded misleadingly; sentences they already flagged are left out.
function unjudged(findings) {
  const flat = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const out = [], seen = new Set();
  const touching = (id, text, statuses) => findings.some((f) => f.documentId === id && statuses.includes(f.status) && f.excerpt && (flat(f.excerpt).includes(text) || text.includes(flat(f.excerpt))));
  const add = (id, raw, why) => {
    const text = flat(raw);
    if (text.split(" ").length < 4 || text.length > 400 || seen.has(id + text) || out.length >= 60 || touching(id, text, ["conflict", "outdated", "historical"])) return;
    seen.add(id + text);
    out.push({ id: "s" + (out.length + 1), documentId: id, document: documents.find((d) => d.id === id)?.name ?? "", text, why: why ?? (touching(id, text, ["verified"]) ? "The rules verified a value in it; its wording was not judged" : "No rule covers this wording") });
  };
  for (const f of findings) if (f.status === "insufficient_evidence" && f.documentId !== source) add(f.documentId, f.excerpt, "The rules could not tie it to one approved fact");
  for (const [id, reading] of readings) if (id !== source && documents.some((d) => d.id === id)) for (const claim of reading.claims) add(id, claim.quote);
  for (const d of documents) if (d.id !== source && ["ok", "partial"].includes(d.ingestion.status)) for (const sentence of sentences(d)) add(d.id, sentence);
  return out;
}
function secondOpinion(findings) {
  if (!has("openai") || !source) return;
  const candidates = unjudged(findings);
  if (!candidates.length && !opinion) return;
  const box = element("section", "", view, "studio-opinion");
  element("h4", "AI findings · meaning and wording", box);
  if (!opinion) {
    element("p", "The rules above compare exact prices, dates, times and limits. They cannot tell whether a sentence changes what the approved source means. OpenAI can read " + candidates.length + (candidates.length === 1 ? " statement" : " statements") + " against the source for that. What it reports is listed here, apart from the findings, and each item needs a person's review.", box);
    button("Review meaning with OpenAI", async () => {
      const passages = passageList();
      state("reviewing", "OpenAI is reading " + candidates.length + " statements against " + passages.length + " approved passages…");
      const reply = await model("review", { statements: candidates.map(({ id, document, text }) => ({ id, document, text })), passages });
      opinion = { ...reply, candidates, passages };
      results();
      const flagged = opinion.kept.filter((item) => item.relation !== "agrees").length;
      state(flagged ? "approval" : "idle", flagged ? flagged + (flagged === 1 ? " statement" : " statements") + " may change the approved meaning. A person must review " + (flagged === 1 ? "it." : "them.") : "OpenAI found no change of meaning. The findings above are unchanged.");
    }, box);
    return;
  }
  const label = { contradicts: "possible contradiction", changes_meaning: "meaning may have changed" };
  for (const item of opinion.kept.filter((entry) => entry.relation !== "agrees")) {
    const statement = opinion.candidates.find((entry) => entry.id === item.statementId), passage = opinion.passages.find((entry) => entry.id === item.passageId);
    const card = element("article", "", box);
    card.dataset.aiFinding = item.relation;
    element("small", "AI finding · " + label[item.relation] + " · " + (item.certain ? "clear from the two quotes" : "uncertain") + " · requires human review", card).dataset.status = item.certain ? "conflict" : "insufficient_evidence";
    element("p", statement.document + " · " + statement.why.charAt(0).toLowerCase() + statement.why.slice(1), card);
    const said = element("blockquote", "", card), at = statement.text.toLowerCase().indexOf(item.statementQuote.toLowerCase());
    if (at >= 0) { said.append(statement.text.slice(0, at)); element("mark", statement.text.slice(at, at + item.statementQuote.length), said); said.append(statement.text.slice(at + item.statementQuote.length)); } else said.textContent = statement.text;
    element("small", "Approved source", card);
    const approved = element("blockquote", "", card), from = passage.text.toLowerCase().indexOf(item.approvedQuote.toLowerCase());
    if (from >= 0) { approved.append(passage.text.slice(0, from)); element("mark", passage.text.slice(from, from + item.approvedQuote.length), approved); approved.append(passage.text.slice(from + item.approvedQuote.length)); } else approved.textContent = passage.text;
    element("p", item.explanation, card);
  }
  const flagged = opinion.kept.filter((entry) => entry.relation !== "agrees").length, agreeing = opinion.kept.length - flagged;
  if (!flagged) element("p", "OpenAI found no statement that changes or contradicts the approved meaning.", box);
  element("p", "Reported by OpenAI (" + opinion.model + ") in " + seconds(opinion.ms) + " after reading " + opinion.candidates.length + " statements. " + (agreeing ? agreeing + (agreeing === 1 ? " other statement restates" : " other statements restate") + " the source in different words. " : "") + "The highlighted words were found word for word in the documents by this app. " + (opinion.discarded.length ? opinion.discarded.length + (opinion.discarded.length === 1 ? " report was" : " reports were") + " discarded because a quote or figure was not in the documents. " : "") + "These are a model's judgement, not verified findings: they are not counted above and change no status.", box, "studio-source");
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
  roles();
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
      await scan(before);
      const impact=view.querySelector(".impact-branches");
      const updates=element("section","",view);
      impact.after(updates);
      element("h4",changed.length+" findings changed status",updates);
      for(const finding of changed){
        const row=element("p",documents.find(d=>d.id===finding.documentId).name+" · "+finding.location+" · "+before.get(finding.id)+" → "+finding.status,updates);
        row.dataset.changedFinding=finding.id;
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches)row.animate([{backgroundColor:"#7954e844"},{backgroundColor:"transparent"}],500);
      }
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
    const shown = facts.length ? status.replaceAll("_", " ") : d.id === source ? "approved source" : "no rule applies";
    const b = button(
      d.name,
      () => {
        selected = d.id;
        results();
      },
      branches,
    );
    element("small", shown, b).dataset.status = status;
    b.setAttribute("aria-pressed", String(selected === d.id));
    thumbnail(d, b);
  }
  sameValueOtherSubject(findings);
  secondOpinion(findings);
  if (selected) {
    const d = documents.find((d) => d.id === selected);
    element("h3", d.name);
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
  const label = element("label", "Verify an answer"),
    q = element("input", "", label);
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
          c.role, doc?.name, c.workingCopy ? "Corrected working copy" : "",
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
        JSON.stringify(
          { facts, result, reviewLog, question, verification, ...(caps && "gemini" in caps ? { models: { roles: caps, geminiReadings: [...readings].map(([documentId, r]) => ({ documentId, model: r.model, ms: r.ms, claims: r.claims, dropped: r.dropped })), openaiSecondOpinion: opinion, openaiExplanations: [...notes].map(([findingId, n]) => ({ findingId, ...n })), openaiReply: draft } } : {}) },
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
      () => save(engine.exportDocument(d)),
      row,
    );
  }
  for(const doc of documents.filter(d=>d.revision>0))button("Download correction list · "+doc.name,()=>save(engine.exportCorrections(doc)),row);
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
    capabilities().then(() => {
      if (demo && (documents.length || visualCheck) && mode !== want) run(demo);
      else if (visualCheck) visual();
      else if (result) results();
      else if (documents.length) onboard();
      else {
        setup();
        if (demo) run(demo);
      }
    });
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
