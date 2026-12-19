// Brand guidelines in the workspace: the screen where a brand is set up, the three brand checks that run
// beside the content checks, and the review of what they find. The workspace passes in what it already has
// (its elements, its model client, its reviewer decisions); nothing here talks to a provider directly.
import { scopedStorage } from "./auth-client.js";
import {
  approve, blankProfile, cleanProfile, colourFindings, decisionKey, draftFrom, fingerprint, hasLanguageRules, languageProfile,
  languageToFinding, normalHex, overlapsWording, problems, readStore, restoreRevision, visualFindings, visualRuleText, wordingFindings, wordingToFinding, writeStore, LIMITS,
} from "./brand-core.js";

const when = (iso) => { try { return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
const SOURCE = { rule: "Rule check · exact match, no model", measured: "Measured from the pixels · no model", "ai-gemini": "AI-assisted · Gemini · requires human review", "ai-fallback": "AI-assisted · OpenAI standing in for Gemini · requires human review", "ai-openai": "AI-assisted · OpenAI · requires human review" };
const mimeOf = (url) => /^data:(image\/[a-z]+);/.exec(url)?.[1] ?? "image/png";
const payload = (dataUrl) => ({ mimeType: mimeOf(dataUrl), dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1) });

/** A logo file, reduced to at most 640 px on a side and kept as a PNG so transparency survives. */
async function logoFromFile(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) throw Error(file.name + " is not a PNG, JPEG or WebP image.");
  if (file.size > 8 * 1024 * 1024) throw Error(file.name + " is larger than 8 MB.");
  const bitmap = await createImageBitmap(file).catch(() => { throw Error(file.name + " could not be opened as an image."); });
  const scale = Math.min(1, LIMITS.logoSide / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return { id: "logo_" + Math.random().toString(36).slice(2, 9), name: file.name.replace(/\.[a-z]+$/i, ""), role: "primary", dataUrl: canvas.toDataURL("image/png") };
}
const looksLikeDesignMd = (text) => /^---\s*\n[\s\S]*?\n---/.test(text) || /```ya?ml/.test(text);

export function createBrand(ctx) {
  const { element, button, dialog } = ctx;
  let store = readStore(scopedStorage);
  let draft = null, draftFrom_ = null, note = null, saved = "", busy = false, selectedKey = "", showGuide = false;
  // Results of the three checks for the audit in progress; kept per image so a re-check only repeats what changed.
  const checks = { visual: null, color: null, language: null };
  const run = { fp: "", perImage: new Map(), language: null, languageKey: "", exact: [], truncated: false };
  let version = 0, memo = null;
  const touch = () => { version++; memo = null; };

  const profiles = () => store.profiles;
  const current = () => store.profiles.find((p) => p.id === store.selectedId) ?? null;
  const persist = () => { const problem = writeStore(scopedStorage, store); if (problem) ctx.error(problem); return !problem; };
  const select = (id) => { store.selectedId = id; persist(); };

  // ---- the checks -------------------------------------------------------------------------------
  const clearChecks = () => { checks.visual = checks.color = checks.language = null; run.exact = []; touch(); };
  async function runChecks(token) {
    const p = current();
    if (!p || !ctx.full()) { clearChecks(); return; }
    const fp = fingerprint(p);
    if (run.fp !== fp) { run.perImage.clear(); run.language = null; run.languageKey = ""; run.fp = fp; }
    const images = ctx.contentImages(), passages = ctx.contentPassages();
    run.exact = wordingFindings(p, passages);
    touch();
    const tick = () => { touch(); ctx.refresh(token); };
    const entry = (image) => { let e = run.perImage.get(image.id); if (!e) run.perImage.set(image.id, e = {}); return e; };
    const live = () => token === ctx.token();

    const language = async () => {
      if (!hasLanguageRules(p)) { checks.language = { state: "off", why: "this brand has no language rules" }; return; }
      if (!passages.length) { checks.language = { state: "off", why: "there is no text to check" }; return; }
      if (!passages.some((x) => !x.fromImage)) { checks.language = { state: "done", note: "only exact wording rules were applied to text read from pictures" }; return; }
      if (!ctx.has("openai")) { checks.language = { state: "done", note: "tone and meaning of the wording were not reviewed: " + (ctx.caps()?.openai?.problem || "OpenAI is off") + ". Only exact matches were checked." }; return; }
      // Text a model read out of a picture (a slogan on a poster) is checked by the exact rules only: a tone opinion on it is not reliable enough to raise.
      const slice = passages.filter((x) => !x.fromImage).slice(0, 80), key = fp + "|" + JSON.stringify(slice.map((x) => [x.documentId, x.place, x.text]));
      run.truncated = passages.length > slice.length;
      if (run.languageKey === key && run.language) { checks.language = { state: "done" }; return; }
      checks.language = { state: "running", since: Date.now(), text: "OpenAI is reviewing " + plural(slice.length, "passage", "passages") + " against the language rules" };
      tick();
      try {
        const reply = await ctx.model("brandlanguage", { profile: languageProfile(p), passages: slice.map((x, i) => ({ id: "bp" + i, document: x.document, place: x.place, text: x.text })) });
        if (!live()) return;
        run.language = { reply, passages: slice }; run.languageKey = key; checks.language = { state: "done" };
      } catch (error) { if (live()) checks.language = { state: "failed", error: error.message }; }
    };
    const colour = async () => {
      const palette = p.colors.filter((c) => normalHex(c.hex)).map((c) => ({ name: c.name || c.hex, hex: normalHex(c.hex) }));
      if (!images.length) { checks.color = { state: "off", why: "there are no images to check" }; return; }
      if (!palette.length) { checks.color = { state: "off", why: "this brand has no approved colours" }; return; }
      const todo = images.filter((i) => !entry(i).color);
      if (todo.length) { checks.color = { state: "running", since: Date.now(), text: "Measuring the colours in " + plural(todo.length, "image", "images") }; tick(); }
      await Promise.all(todo.map(async (image) => {
        const e = entry(image);
        try { e.colorError = null; e.color = await ctx.model("brandcolors", { image: { mimeType: image.file.type || "image/png", dataBase64: await ctx.base64(image.file) }, palette, tolerance: p.tolerance }); }
        catch (error) { e.color = null; e.colorError = error.message; }
      }));
      if (!live()) return;
      const failed = images.filter((i) => entry(i).colorError);
      checks.color = failed.length ? { state: "failed", error: entry(failed[0]).colorError } : { state: "done" };
    };
    const visual = async () => {
      if (!images.length) { checks.visual = { state: "off", why: "there are no images to check" }; return; }
      if (!p.logos.length) { checks.visual = { state: "off", why: "this brand has no approved logo to compare with" }; return; }
      if (!ctx.has("gemini")) { checks.visual = { state: "off", why: ctx.caps()?.gemini?.problem || "Gemini is off" }; return; }
      const todo = images.filter((i) => !entry(i).inspect);
      if (todo.length) { checks.visual = { state: "running", since: Date.now(), text: "Gemini is inspecting " + plural(todo.length, "image", "images") + " against the approved logo" }; tick(); }
      const logos = [...p.logos].sort((a, b) => (a.role === "primary" ? -1 : 1) - (b.role === "primary" ? -1 : 1)).slice(0, 3).map((l) => payload(l.dataUrl));
      for (const image of todo) {
        const e = entry(image);
        try { e.inspectError = null; e.inspect = await ctx.model("brandinspect", { logos, candidate: { mimeType: image.file.type || "image/png", dataBase64: await ctx.base64(image.file) }, rules: visualRuleText(p) }); }
        catch (error) { e.inspect = null; e.inspectError = error.message; }
        if (!live()) return;
        tick();
      }
      const failed = images.filter((i) => entry(i).inspectError);
      checks.visual = failed.length ? { state: "failed", error: entry(failed[0]).inspectError } : { state: "done" };
    };
    await Promise.allSettled([language().then(tick), colour().then(tick), visual().then(tick)]);
  }

  // ---- what the checks found --------------------------------------------------------------------
  function all() {
    if (memo) return memo;
    const p = current();
    if (!p) return (memo = []);
    const out = run.exact.map(wordingToFinding);
    if (run.language) {
      for (const item of run.language.reply.kept ?? []) {
        const passage = run.language.passages[Number(String(item.passageId).slice(2))];
        if (!passage) continue;
        if (!overlapsWording({ quote: item.quote, documentId: passage.documentId, place: passage.place }, run.exact)) out.push(languageToFinding(item, passage));
      }
    }
    for (const image of ctx.contentImages()) {
      const e = run.perImage.get(image.id);
      if (!e) continue;
      const meta = { documentId: image.id, document: image.file.name };
      const fs = [...(e.color ? colourFindings(e.color, meta) : []), ...(e.inspect ? visualFindings(e.inspect, meta) : [])];
      for (const f of fs) f.imageId = image.id;
      out.push(...fs);
    }
    for (const f of out) { f.key = decisionKey(run.fp, f); f.settled = ctx.reviewed.has(f.key); }
    // Two findings with the same key are the same finding.
    return (memo = out.filter((f, i) => out.findIndex((g) => g.key === f.key) === i));
  }
  const open = () => all().filter((f) => !f.settled && !f.unconfirmed);
  const unconfirmed = () => all().filter((f) => !f.settled && f.unconfirmed);
  const active = () => Boolean(current()) && ctx.full();
  const running = () => Object.entries(checks).filter(([, c]) => c?.state === "running").map(([name]) => name);
  const failed = () => Object.entries(checks).filter(([, c]) => c?.state === "failed");

  /** Everything brand-related that did not happen, in the same words the readiness panel uses. */
  function gaps() {
    const p = current();
    if (!p || !ctx.full()) return [];
    const out = [], images = ctx.contentImages();
    if (checks.visual?.state === "failed") out.push(plural(images.filter((i) => run.perImage.get(i.id)?.inspectError).length, "image was", "images were") + " not inspected for brand identity (" + checks.visual.error + ")");
    if (checks.visual?.state === "off" && images.length) out.push(plural(images.length, "image was", "images were") + " not compared with the brand's logo: " + checks.visual.why);
    if (checks.color?.state === "failed") out.push("the colours of " + plural(images.filter((i) => run.perImage.get(i.id)?.colorError).length, "image were", "images were") + " not measured (" + checks.color.error + ")");
    if (checks.color?.state === "off" && images.length) out.push("brand colours were not measured: " + checks.color.why);
    const photos = images.filter((i) => run.perImage.get(i.id)?.color?.photographic);
    if (photos.length) out.push("colour rules were not applied to " + plural(photos.length, "photographic image", "photographic images") + " (" + photos.map((i) => i.file.name).join(", ") + "): pixel colours in a photograph are not brand colours");
    if (checks.language?.state === "failed") out.push("brand language was not reviewed (" + checks.language.error + ")");
    if (checks.language?.note) out.push(checks.language.note.charAt(0).toLowerCase() + checks.language.note.slice(1).replace(/\.$/, ""));
    if (run.truncated) out.push("only the first 80 passages were reviewed for brand language");
    const flat = ctx.contentDocs().filter((d) => ["pdf", "deck", "html"].includes(d.kind));
    if (flat.length) out.push("logos and colours were not inspected in " + flat.map((d) => d.name).join(", ") + ": only image files are inspected visually, and these pages and slides were not rendered and looked at");
    const loose = unconfirmed();
    if (loose.length) out.push(plural(loose.length, "brand observation is", "brand observations are") + " unconfirmed and still needs a person (" + loose.map((f) => f.title.toLowerCase()).join("; ") + ")");
    return out;
  }
  const label = { visual: "Brand identity · Gemini", color: "Brand colours · measured", language: "Brand language · rules and OpenAI" };
  function rows() {
    const mine = all();
    const count = (kinds) => mine.filter((f) => !f.settled && !f.unconfirmed && kinds.includes(f.kind)).length;
    const imgs = ctx.contentImages().filter((i) => run.perImage.get(i.id)?.inspect).length;
    return [
      { name: [...run.perImage.values()].some((e) => e.inspect?.fallbackFor) && checks.visual?.state === "done" ? "Brand identity · OpenAI (fallback)" : label.visual, check: checks.visual, count: count(["logo", "layout", "typography"]), done: "Inspected " + plural(imgs, "image", "images") + "; nothing open.", noun: "brand finding" },
      { name: label.color, check: checks.color, count: count(["colour"]), done: "Measured " + plural(ctx.contentImages().filter((i) => run.perImage.get(i.id)?.color).length, "image", "images") + "; nothing outside the palette.", noun: "colour finding" },
      { name: label.language, check: checks.language, count: count(["prohibited", "terminology", "capitalization", "tone", "semantic"]), done: "Checked " + plural(ctx.contentPassages().length, "passage", "passages") + "; nothing open.", noun: "wording finding" },
    ];
  }
  function milestoneRows() {
    const step = (c) => (!c ? "pending" : c.state === "running" ? "processing" : c.state === "failed" ? "failed" : c.state === "off" ? "incomplete" : "completed");
    const detail = (c, done) => (!c ? "" : c.state === "running" ? c.text + "…" : c.state === "failed" ? "Did not finish: " + c.error : c.state === "off" ? "Not run: " + c.why + "." : c.note ?? done);
    return [["Inspecting brand identity", step(checks.visual), detail(checks.visual, "Logos compared with the approved logo.")], ["Measuring brand colours", step(checks.color), detail(checks.color, "Colours measured from the pixels.")], ["Reviewing brand language", step(checks.language), detail(checks.language, "Wording checked against the language rules.")]];
  }

  // ---- brand selector in the audit ---------------------------------------------------------------
  function selector(parent) {
    if (!ctx.full()) return;
    const box = element("label", "Brand guidelines (optional)", parent, "intake-brand"), choice = element("select", "", box);
    element("option", "No brand guidelines", choice).value = "";
    for (const p of profiles()) element("option", p.name + " · revision " + p.rev, choice).value = p.id;
    choice.value = current()?.id ?? "";
    choice.onchange = () => { select(choice.value); ctx.brandChosen(); ctx.pose("curious", choice); };
    if (!profiles().length) element("span", "None saved yet. Open Brand guidelines in the sidebar to set one up; ordinary checks work without one.", parent, "hint");
    else if (current()) element("span", "Brand checks run beside the factual checks: logo and colour in images, and wording everywhere.", parent, "hint");
    button("Manage brand guidelines", () => screen(), parent);
  }

  // ---- the brand screen --------------------------------------------------------------------------
  function field(parent, text, control, hint) {
    const label = element("label", text, parent, "bf");
    label.append(control);
    if (hint) element("small", hint, label, "bf-hint");
    return label;
  }
  const input = (value, set, attrs = {}) => { const i = Object.assign(document.createElement("input"), { type: "text", value: value ?? "", ...attrs }); i.oninput = () => set(i.value); i.onfocus = () => ctx.pose("curious", i); i.onblur = ctx.settle; return i; };
  const area = (value, set, rows = 3) => { const a = Object.assign(document.createElement("textarea"), { value: value ?? "", rows }); a.oninput = () => set(a.value); a.onfocus = () => ctx.pose("curious", a); a.onblur = ctx.settle; return a; };
  const list = (values) => (values ?? []).join("\n");

  function screen() {
    ctx.show("brand", "What makes you, you?");
    ctx.clear();
    ctx.roles?.();
    const v = ctx.view();
    if (!draft) {
      ctx.state("idle", "Give Pip a reference for how your brand should look and sound.", "welcome");
      ctx.pose("welcome");
      setTimeout(() => ctx.pose("curious"), 1200);
      methods(v);
      saved && element("p", saved, v, "bf-saved").setAttribute("role", "status");
      savedList(v);
      return;
    }
    editor(v);
  }
  function methods(v) {
    const box = element("div", "", v, "brand-methods");
    const card = (title, text, label, action, id) => {
      const c = element("div", "", box, "brand-method");
      element("h3", title, c); element("p", text, c);
      const b = button(label, action, c, id === "upload"); b.id = "brand-" + id;
      return c;
    };
    const upload = card("Upload a brand guide", "A DESIGN.md, a PDF or text guide, and your approved logo files. Pip reads them into a draft you check and approve.", "Choose files", () => picker.click(), "upload");
    const picker = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept: ".md,.markdown,.txt,.pdf,.png,.jpg,.jpeg,.webp,text/plain,text/markdown,application/pdf,image/png,image/jpeg,image/webp" });
    picker.hidden = true; picker.id = "brand-files"; picker.setAttribute("aria-label", "Brand guide or logo files");
    upload.append(picker);
    picker.onchange = () => { const files = [...picker.files]; picker.value = ""; ctx.run(() => importFiles(files)); };
    upload.ondragover = (e) => { e.preventDefault(); upload.classList.add("over"); ctx.pose("curious", upload); };
    upload.ondragleave = () => { upload.classList.remove("over"); ctx.settle(); };
    upload.ondrop = (e) => { e.preventDefault(); upload.classList.remove("over"); ctx.run(() => importFiles([...e.dataTransfer.files])); };
    card("Configure manually", "Type the colours, fonts, wording rules and logos yourself. Good for a short brand, or to start from nothing.", "Start from scratch", () => { draft = blankProfile(); draftFrom_ = null; note = null; saved = ""; screen(); }, "manual");
  }
  function savedList(v) {
    if (!profiles().length) return;
    element("h3", "Saved brand guidelines", v);
    const box = element("ul", "", v, "brand-saved");
    for (const p of profiles()) {
      const row = element("li", "", box), text = element("div", "", row);
      element("b", p.name, text);
      element("span", "Revision " + p.rev + " · saved " + when(p.savedAt) + " · " + plural(p.logos.length, "logo", "logos") + ", " + plural(p.colors.length, "colour", "colours") + ", " + plural(p.terms.length + p.prohibited.length + p.capitalization.length, "wording rule", "wording rules"), text, "hint");
      if (store.selectedId === p.id) element("span", "Used for audits", text, "tag");
      const actions = element("div", "", row, "studio-actions");
      if (store.selectedId !== p.id) button("Use for audits", () => { select(p.id); ctx.brandChosen(); saved = p.name + " will be checked in new audits."; screen(); }, actions);
      else button("Stop using", () => { select(""); ctx.brandChosen(); screen(); }, actions);
      button("Edit", () => { draft = cleanProfile(JSON.parse(JSON.stringify(p))); draftFrom_ = p.id; note = null; saved = ""; screen(); }, actions);
      button("Delete", () => {
        if (!confirm("Delete the brand guidelines “" + p.name + "”? Audits stop using them. This cannot be undone.")) return;
        store.profiles = store.profiles.filter((x) => x.id !== p.id);
        if (store.selectedId === p.id) store.selectedId = "";
        persist(); ctx.brandChosen(); saved = "Deleted " + p.name + "."; screen();
      }, actions);
    }
  }

  // Reading what was uploaded into a draft. Nothing is saved or used until it is approved.
  async function importFiles(files) {
    if (!files.length) return;
    ctx.state("reading", "Reading your brand material…");
    const logos = [], guides = [], failures = [];
    for (const file of files) {
      try {
        if (/^image\//.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name)) logos.push(await logoFromFile(file));
        else if (/\.(md|markdown|txt|pdf)$/i.test(file.name) || /^(text\/|application\/pdf)/.test(file.type)) {
          if (file.size > 15 * 1024 * 1024) throw Error(file.name + " is larger than 15 MB.");
          guides.push({ file, text: await ctx.fileText(file) });
        } else failures.push(file.name + " is not a type Pip can read here. Use DESIGN.md, PDF, plain text, or a PNG, JPEG or WebP logo.");
      } catch (error) { failures.push(error.message); }
    }
    let design = null, extracted = null; const notes = [], sources = [];
    for (const g of guides) {
      if (!g.text || g.text.trim().length < 20) { failures.push(g.file.name + " has no readable text. A scanned PDF needs OCR first, or use the manual setup."); continue; }
      sources.push(g.file.name);
      if (!design && looksLikeDesignMd(g.text)) {
        try {
          const parsed = await ctx.model("brandparse", { markdown: g.text });
          if (parsed.ok) { design = parsed; notes.push(g.file.name + " was read with Google's DESIGN.md parser: " + plural(parsed.colors.length, "colour", "colours") + " and " + plural(parsed.typography.length, "typography token", "typography tokens") + "."); for (const f of parsed.findings.filter((x) => x.severity === "error" || x.severity === "warning")) notes.push("DESIGN.md " + f.severity + ": " + f.message); }
          else notes.push(g.file.name + " looks like a DESIGN.md but could not be read as one: " + parsed.problem + " Its text was read as an ordinary guide instead.");
        } catch (error) { notes.push(g.file.name + ": the DESIGN.md parser did not answer (" + error.message + ")."); }
      }
    }
    const proseSource = design ? design.prose : guides.map((g) => g.text).join("\n\n");
    if (guides.length && proseSource && proseSource.trim().length >= 40) {
      if (!ctx.has("openai")) notes.push("Wording rules (tone, terminology, prohibited phrases) were not read from the text because OpenAI is off. Add them by hand below.");
      else {
        ctx.state("reviewing", "OpenAI is reading the guide into rules…");
        try {
          extracted = await ctx.model("brandextract", { text: proseSource });
          notes.push("OpenAI read the rules from the text; each name, term, colour and font it listed is in your document word for word." + (extracted.dropped?.length ? " " + plural(extracted.dropped.length, "item was", "items were") + " dropped because it was not in the text: " + extracted.dropped.slice(0, 5).join("; ") + "." : ""));
        } catch (error) { notes.push("OpenAI could not read the wording rules (" + error.message + "). Add them by hand below."); }
      }
    }
    if (!design && !extracted && !logos.length) {
      ctx.error(failures.join("\n") || "Nothing usable was found in those files.");
      ctx.state("insufficient_evidence", "Pip could not read a brand guide from those files. Try a DESIGN.md or text guide, or configure the brand by hand.");
      return;
    }
    const base = draft ?? blankProfile();
    const next = draftFrom({ name: base.name, design, extracted, logos: [...(draft?.logos ?? []), ...logos] });
    draft = draft ? cleanProfile({ ...base, name: base.name || next.name, logos: next.logos, colors: [...base.colors, ...next.colors.filter((c) => !base.colors.some((x) => normalHex(x.hex) === normalHex(c.hex)))], tone: base.tone || next.tone, terms: [...base.terms, ...next.terms], prohibited: [...new Set([...base.prohibited, ...next.prohibited])], capitalization: [...new Set([...base.capitalization, ...next.capitalization])], headingFonts: base.headingFonts.length ? base.headingFonts : next.headingFonts, bodyFonts: base.bodyFonts.length ? base.bodyFonts : next.bodyFonts, logoRules: base.logoRules || next.logoRules, designRules: base.designRules || next.designRules }) : next;
    draftFrom_ = draftFrom_ ?? null;
    note = { sources, notes, failures };
    saved = "";
    screen();
    ctx.pose("positive");
    setTimeout(() => ctx.state("approval", "Check each field, then approve. Nothing is used until you save.", "awaiting"), 900);
  }

  function editor(v) {
    const p = draft, exists = profiles().find((x) => x.id === p.id);
    ctx.state("approval", exists ? "Editing " + p.name + ". Changes apply to new checks once you save." : "Check each field, then approve. Nothing is used until you save.", "awaiting");
    if (note) {
      const box = element("div", "", v, "brand-note");
      element("b", note.sources.length ? "Draft read from " + note.sources.join(", ") : "Draft", box);
      element("span", " · not approved yet. Pip may have misread something, so check every field before saving.", box);
      for (const n of note.notes) element("p", n, box);
      for (const f of note.failures) element("p", f, box, "bf-problem");
    }
    // Identity
    const identity = element("section", "", v, "bf-section");
    element("h3", "Brand identity", identity);
    field(identity, "Brand name", input(p.name, (x) => (p.name = x), { maxLength: 80, placeholder: "For example: Tidewell" })).querySelector("input").id = "bf-name";
    element("h4", "Approved logos", identity);
    const logos = element("ul", "", identity, "bf-logos");
    p.logos.forEach((logo, i) => {
      const li = element("li", "", logos), img = element("img", "", li);
      img.src = logo.dataUrl; img.alt = "Approved logo: " + logo.name;
      const text = element("div", "", li);
      text.append(input(logo.name, (x) => (logo.name = x), { maxLength: 80, ariaLabel: "Logo name" }));
      const role = element("select", "", text); role.setAttribute("aria-label", "Logo role");
      element("option", "Primary logo", role).value = "primary"; element("option", "Approved variation", role).value = "variation"; role.value = logo.role; role.onchange = () => (logo.role = role.value);
      button("Remove", () => { p.logos.splice(i, 1); screen(); }, li);
    });
    if (!p.logos.length) element("p", "No approved logo yet. Without one, Pip cannot compare logos in your content.", identity, "hint");
    const add = element("label", "Add approved logo files", identity, "btn-file"), logoInput = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" });
    logoInput.id = "bf-logo-input"; add.append(logoInput);
    logoInput.onchange = async () => {
      const files = [...logoInput.files]; logoInput.value = "";
      const problemsHere = [];
      for (const file of files) { try { if (p.logos.length >= LIMITS.logos) throw Error("A brand can have up to " + LIMITS.logos + " logos."); p.logos.push(await logoFromFile(file)); ctx.pose("ack"); } catch (error) { problemsHere.push(error.message); } }
      screen(); if (problemsHere.length) ctx.error(problemsHere.join("\n"));
    };
    field(identity, "Logo usage restrictions", area(p.logoRules, (x) => (p.logoRules = x), 3), "How the logo must and must not be used. Pip shows this to Gemini when it inspects images.");
    // Colours
    const colours = element("section", "", v, "bf-section");
    element("h3", "Colour palette", colours);
    const rowsBox = element("ul", "", colours, "bf-colors");
    p.colors.forEach((c, i) => {
      const li = element("li", "", rowsBox), swatch = element("span", "", li, "swatch");
      const paint = () => { const hex = normalHex(c.hex); swatch.style.background = hex ?? "transparent"; swatch.dataset.valid = String(Boolean(hex)); };
      paint();
      li.append(input(c.name, (x) => (c.name = x), { maxLength: 40, placeholder: "Name", ariaLabel: "Colour name" }));
      const role = element("select", "", li); role.setAttribute("aria-label", "Colour role");
      for (const r of ["primary", "secondary", "accent"]) element("option", r[0].toUpperCase() + r.slice(1), role).value = r;
      role.value = c.role; role.onchange = () => (c.role = role.value);
      const hex = input(c.hex, (x) => { c.hex = x; paint(); hex.setAttribute("aria-invalid", String(!normalHex(x))); }, { maxLength: 9, placeholder: "#1F4D3A", ariaLabel: "HEX value" });
      hex.className = "hex"; li.append(hex);
      button("Remove", () => { p.colors.splice(i, 1); screen(); }, li);
    });
    button("Add colour", () => { p.colors.push({ id: "c" + Date.now(), name: "", role: p.colors.length ? "accent" : "primary", hex: "" }); screen(); }, colours);
    const tol = Object.assign(document.createElement("input"), { type: "number", min: 2, max: 40, step: 1, value: p.tolerance }); tol.oninput = () => (p.tolerance = Number(tol.value) || 10);
    field(colours, "Colour tolerance (ΔE)", tol, "How close a measured colour must be to count as an approved one. 10 is a clear but forgiving match; lower is stricter.");
    // Typography
    const type = element("section", "", v, "bf-section");
    element("h3", "Typography", type);
    field(type, "Heading fonts", input(p.headingFonts.join(", "), (x) => (p.headingFonts = x.split(",").map((s) => s.trim()).filter(Boolean)), { placeholder: "Comma separated" }));
    field(type, "Body fonts", input(p.bodyFonts.join(", "), (x) => (p.bodyFonts = x.split(",").map((s) => s.trim()).filter(Boolean)), { placeholder: "Comma separated" }));
    field(type, "Approved alternatives", input(p.altFonts.join(", "), (x) => (p.altFonts = x.split(",").map((s) => s.trim()).filter(Boolean)), { placeholder: "Comma separated" }), "Fonts are kept as part of the guideline. Pip never claims to identify a font from a flattened image; any visual impression is shown as unconfirmed.");
    // Language
    const language = element("section", "", v, "bf-section");
    element("h3", "Brand language", language);
    field(language, "Tone of voice", area(p.tone, (x) => (p.tone = x), 2), "OpenAI reviews wording against this. Findings are AI-assisted and need a person.");
    element("h4", "Approved terminology", language);
    const termBox = element("ul", "", language, "bf-terms");
    p.terms.forEach((t, i) => {
      const li = element("li", "", termBox);
      li.append(input(t.use, (x) => (t.use = x), { placeholder: "Say…", ariaLabel: "Approved term" }), input(t.avoid.join(", "), (x) => (t.avoid = x.split(",").map((s) => s.trim()).filter(Boolean)), { placeholder: "…not (comma separated)", ariaLabel: "Variants to avoid" }));
      button("Remove", () => { p.terms.splice(i, 1); screen(); }, li);
    });
    button("Add term", () => { p.terms.push({ use: "", avoid: [], note: "" }); screen(); }, language);
    field(language, "Prohibited phrases", area(list(p.prohibited), (x) => (p.prohibited = x.split("\n").map((s) => s.trim()).filter(Boolean)), 3), "One per line. Matched exactly, whole words, any capital letters.");
    field(language, "Names and capitalisation", area(list(p.capitalization), (x) => (p.capitalization = x.split("\n").map((s) => s.trim()).filter(Boolean)), 2), "One per line, written exactly as it should appear. “Tide Well” and “tidewell” are flagged when the rule says “Tidewell”.");
    // Design
    const design = element("section", "", v, "bf-section");
    element("h3", "Design rules", design);
    field(design, "Layout, spacing and placement", area(p.designRules, (x) => (p.designRules = x), 4), "Logo placement, spacing, layout guidance, anything else a reviewer should hold content to. Gemini only judges what it can see in an image.");
    // History
    if (exists?.history?.length) {
      const hist = element("section", "", v, "bf-section");
      element("h3", "Revision history", hist);
      const ul = element("ul", "", hist, "bf-history");
      for (const h of exists.history) {
        const li = element("li", "", ul);
        element("span", "Revision " + h.rev + " · " + when(h.at) + " · " + h.summary, li);
        if (h.rev !== exists.rev) button("Restore these rules", () => { const back = restoreRevision(exists, h.rev); if (back) { draft = back; screen(); } }, li);
      }
    }
    const bar = element("div", "", v, "bf-bar"), problem = element("p", "", bar, "bf-problem");
    problem.setAttribute("role", "alert");
    const save = button("Save approved guidelines", () => {
      const errors = problems(cleanProfile(draft));
      problem.textContent = errors.join(" ");
      if (errors.length) { ctx.pose("error"); setTimeout(ctx.settle, 900); return; }
      const before = profiles().find((x) => x.id === draft.id) ?? null, next = approve(before, draft);
      store.profiles = before ? store.profiles.map((x) => (x.id === next.id ? next : x)) : [...store.profiles, next];
      const changed = !before || before.rev !== next.rev;
      if (!store.selectedId) store.selectedId = next.id;
      if (!persist()) return;
      draft = null; note = null;
      saved = changed ? "Saved “" + next.name + "” as revision " + next.rev + ". " + (store.selectedId === next.id ? "New audits will check against it." : "") : "No change to the rules; “" + next.name + "” is still revision " + next.rev + ".";
      if (changed && before && store.selectedId === next.id) ctx.brandChanged(before.rev, next.rev);
      screen(); ctx.pose("positive");
    }, bar, true);
    save.id = "bf-save";
    button("Discard changes", () => { draft = null; note = null; saved = ""; screen(); }, bar);
  }

  // ---- reviewing the findings --------------------------------------------------------------------
  function cropFrom(file, box, parent, caption) {
    const figure = element("figure", "", parent), canvas = element("canvas", "", figure);
    element("figcaption", caption, figure);
    const picture = new Image(); picture.onload = () => {
      const [y0, x0, y1, x1] = box, pad = 10, sx = Math.max(0, (x0 / 1000) * picture.naturalWidth - pad), sy = Math.max(0, (y0 / 1000) * picture.naturalHeight - pad);
      const sw = Math.min(picture.naturalWidth - sx, ((x1 - x0) / 1000) * picture.naturalWidth + pad * 2), sh = Math.min(picture.naturalHeight - sy, ((y1 - y0) / 1000) * picture.naturalHeight + pad * 2);
      canvas.width = sw; canvas.height = sh; canvas.getContext("2d").drawImage(picture, sx, sy, sw, sh, 0, 0, sw, sh); URL.revokeObjectURL(picture.src);
    };
    picture.src = URL.createObjectURL(file);
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", caption);
  }
  function asset(parent, file, boxes) {
    const figure = element("figure", "", parent, "brand-asset"), canvas = element("canvas", "", figure);
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", file.name + (boxes.length ? " with the evidence region marked" : ""));
    const picture = new Image(); picture.onload = () => {
      canvas.width = picture.naturalWidth; canvas.height = picture.naturalHeight;
      const g = canvas.getContext("2d"); g.drawImage(picture, 0, 0);
      boxes.forEach(([y0, x0, y1, x1], i) => {
        const X0 = (x0 / 1000) * canvas.width, Y0 = (y0 / 1000) * canvas.height, W = ((x1 - x0) / 1000) * canvas.width, H = ((y1 - y0) / 1000) * canvas.height, size = Math.max(18, canvas.width / 36);
        g.lineWidth = Math.max(4, canvas.width / 220); g.strokeStyle = "#ED1761"; g.strokeRect(X0, Y0, W, H);
        g.fillStyle = "#ED1761"; g.fillRect(X0, Y0 - size * 1.2 < 0 ? Y0 : Y0 - size * 1.2, size * 1.2, size * 1.2);
        g.fillStyle = "#fff"; g.font = "700 " + size + "px sans-serif"; g.textBaseline = "top"; g.fillText(String(i + 1), X0 + size * 0.3, (Y0 - size * 1.2 < 0 ? Y0 : Y0 - size * 1.2) + size * 0.1);
      });
      URL.revokeObjectURL(picture.src);
    };
    picture.src = URL.createObjectURL(file);
    element("figcaption", file.name, figure);
  }
  const swatchCard = (parent, caption, hex, extra) => { const c = element("figure", "", parent, "brand-swatch"); element("span", "", c, "swatch big").style.background = hex; element("figcaption", caption + " · " + hex.toUpperCase() + (extra ? " · " + extra : ""), c); };

  function guideExcerpt(parent, f) {
    const p = current(), box = element("div", "", parent, "brand-guide");
    element("h5", "Approved guideline · " + p.name + ", revision " + p.rev, box);
    if (f.kind === "logo") { for (const logo of p.logos) { const fig = element("figure", "", box), img = element("img", "", fig); img.src = logo.dataUrl; img.alt = logo.name; element("figcaption", logo.name + " · " + logo.role, fig); } if (p.logoRules) element("p", p.logoRules, box); }
    else if (f.kind === "colour") { for (const c of p.colors) swatchCard(box, c.name || c.role, normalHex(c.hex) ?? "#ffffff", c.role); element("p", "Tolerance: ΔE " + p.tolerance, box, "hint"); }
    else if (["layout", "typography"].includes(f.kind)) element("p", p.designRules || visualRuleText(p) || "No design rules are written down.", box);
    else element("p", f.rule, box);
  }
  /** One finding's evidence, side by side: the approved rule beside what was found. */
  function detail(parent, f, onChange) {
    const p = current(), image = ctx.contentImages().find((i) => i.id === f.imageId);
    const head = element("header", "", parent, "brand-head");
    element("h4", f.title, head);
    const tags = element("div", "", head, "brand-tags");
    element("span", SOURCE[f.source] ?? "", tags, "tag" + (f.source.startsWith("ai") ? " ai" : ""));
    element("span", f.settled ? "Accepted by the reviewer" : f.unconfirmed ? "Unconfirmed · needs a person" : "Needs review", tags, "tag status").dataset.status = f.settled ? "settled" : f.unconfirmed ? "unconfirmed" : "open";
    element("p", f.document + (f.place ? " · " + f.place : ""), parent, "brand-where");
    const pair = element("div", "", parent, "brand-pair");
    const left = element("section", "", pair), right = element("section", "", pair);
    element("h5", "Approved", left); element("h5", "Found", right);
    if (f.evidence?.type === "logo") {
      const logo = p.logos[(f.evidence.approvedIndex ?? 1) - 1] ?? p.logos.find((l) => l.role === "primary") ?? p.logos[0];
      if (logo) { const fig = element("figure", "", left), img = element("img", "", fig); img.src = logo.dataUrl; img.alt = "Approved logo: " + logo.name; element("figcaption", "Approved logo · " + logo.name, fig); }
      element("p", f.rule, left);
      if (f.evidence.box && image) cropFrom(image.file, f.evidence.box, right, "Logo found in " + image.file.name);
      else element("p", "No region could be marked in the image.", right, "hint");
      element("p", f.observed, right);
    } else if (f.evidence?.type === "colour") {
      swatchCard(left, f.evidence.nearest.name, f.evidence.nearest.hex, "closest approved");
      element("p", f.rule, left);
      swatchCard(right, "Sampled colour", f.evidence.hex, (f.evidence.share * 100).toFixed(1) + "% of the image");
      element("p", "Measured from the pixels in the regions numbered in the picture.", right, "hint");
    } else if (f.evidence?.type === "text") {
      element("p", f.rule, left, "brand-rule");
      ctx.quote(right, f.evidence.sentence, f.evidence.matched);
    } else {
      element("p", f.rule, left, "brand-rule");
      element("p", f.observed, right);
      if (f.evidence?.box && image) cropFrom(image.file, f.evidence.box, right, "Region in " + image.file.name);
    }
    element("h5", "Why", parent); element("p", f.explanation || f.observed, parent);
    element("h5", "Suggested resolution", parent); element("p", f.resolution, parent);
    if (f.suggestion) { const s = element("div", "", parent, "brand-suggest"); element("small", f.source.startsWith("ai") ? "Suggested wording · AI-assisted · a person decides" : "Suggested wording", s); ctx.quote(s, f.suggestion, f.replacement ?? ""); }
    const row = element("div", "", parent, "studio-actions");
    if (f.settled) button("Reopen", () => { ctx.reviewed.delete(f.key); ctx.touchReview(); touch(); onChange(); }, row);
    else button("Accept difference", () => { ctx.reviewed.set(f.key, "accepted"); ctx.logReview(f); touch(); ctx.pose("ack"); onChange(); }, row, true);
    button(showGuide ? "Hide approved guideline" : "View approved guideline", () => { showGuide = !showGuide; onChange(); }, row);
    const replace = element("label", "Replace asset & re-check", row, "btn-file"), file = Object.assign(document.createElement("input"), { type: "file", accept: f.imageId ? "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" : ".pdf,.pptx,.html,.htm,.txt" });
    file.setAttribute("aria-label", "Replace " + f.document + " and re-check"); replace.append(file);
    file.onchange = () => { const chosen = file.files[0]; file.value = ""; if (chosen) ctx.run(() => ctx.replaceAsset(f, chosen)); };
    if (showGuide) guideExcerpt(parent, f);
    element("p", f.settled ? "Human review: accepted. The finding stays on record in the report." : "Human review: not yet decided. Pip does not change your files; replace the asset or accept the difference.", parent, "hint");
  }
  function review(parent, onChange) {
    const p = current(), mine = all();
    const section = element("section", "", parent, "brand-review");
    section.id = "brand-review";
    const head = element("div", "", section, "brand-review-head");
    element("h3", "Brand consistency", head);
    element("span", p.name + " · revision " + p.rev, head, "hint");
    const note = element("p", "", section, "studio-source");
    const ran = ["visual", "color", "language"].filter((k) => checks[k]?.state === "done").length;
    note.textContent = "Checked against your approved guidelines. Logo comparison and visible rules: Gemini. Colours: measured from the pixels. Wording: exact rules, then OpenAI for tone and meaning. AI findings need a person. Names are held to their spelling in typed text only; inside a picture a name is usually the logo, which has its own check.";
    for (const [name, c] of Object.entries(checks)) if (c?.state === "running") { const line = element("p", c.text + " · ", section); element("span", "0 s", line).dataset.since = c.since; }
    if (!mine.length) { element("p", ran ? "No brand findings. " + ran + " of 3 brand checks ran; see the readiness panel for any that did not." : "No brand checks have run yet.", section, "brand-clear"); return; }
    if (!mine.some((f) => f.key === selectedKey)) selectedKey = (mine.find((f) => !f.settled) ?? mine[0]).key;
    const grid = element("div", "", section, "brand-grid"), nav = element("nav", "", grid, "brand-list"), main = element("div", "", grid, "brand-main"), side = element("div", "", grid, "brand-detail");
    nav.setAttribute("aria-label", "Brand findings");
    for (const f of mine) {
      const b = element("button", "", nav); b.type = "button";
      element("b", f.title, b); element("span", f.document + (f.place ? " · " + f.place : ""), b);
      element("small", f.settled ? "Accepted" : f.unconfirmed ? "Unconfirmed" : SOURCE[f.source].split(" · ")[0], b);
      if (f.key === selectedKey) b.setAttribute("aria-current", "true");
      b.onclick = () => { selectedKey = f.key; ctx.pose("evidence", main); onChange(); };
    }
    const f = mine.find((x) => x.key === selectedKey);
    const image = ctx.contentImages().find((i) => i.id === f.imageId);
    if (image) {
      const boxes = f.evidence?.type === "text" ? [] : f.evidence?.type === "logo" ? (f.evidence.box ? [f.evidence.box] : []) : f.evidence?.type === "colour" ? f.evidence.regions : f.evidence?.box ? [f.evidence.box] : [];
      asset(main, image.file, boxes);
      element("p", boxes.length ? "Marked: " + plural(boxes.length, "region", "regions") + (f.evidence?.type === "colour" ? ", each an area of that colour found in the pixels." : ", as located by " + (f.provider ?? "the model") + ".") : "No region is marked: none could be located for this finding.", main, "hint");
      if (f.evidence?.type === "text") { element("h5", "Text read from the image", main); ctx.quote(main, f.evidence.sentence, f.evidence.matched); }
    } else if (f.evidence?.type === "text") {
      element("h5", "In context", main); ctx.quote(main, f.evidence.sentence, f.evidence.matched);
      element("p", f.document + (f.place ? " · " + f.place : ""), main, "hint");
    }
    detail(side, f, onChange);
  }

  // ---- for the report ----------------------------------------------------------------------------
  function report() {
    const p = current();
    if (!p || !ctx.full()) return null;
    return {
      profile: { name: p.name, revision: p.rev, savedAt: p.savedAt, fingerprint: run.fp, logos: p.logos.map((l) => ({ name: l.name, role: l.role })), colours: p.colors.map((c) => ({ name: c.name, role: c.role, hex: normalHex(c.hex) })), tolerance: p.tolerance, tone: p.tone, terms: p.terms, prohibited: p.prohibited, capitalization: p.capitalization },
      checks: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, c ? { state: c.state, why: c.why, error: c.error, note: c.note } : null])),
      findings: all().map((f) => ({ kind: f.kind, title: f.title, source: SOURCE[f.source], document: f.document, place: f.place || null, approvedRule: f.rule, observed: f.observed, evidence: f.evidence, explanation: f.explanation, suggestedResolution: f.resolution, review: f.settled ? "accepted by the reviewer" : f.unconfirmed ? "unconfirmed, needs a person" : "needs review" })),
      gaps: gaps(),
    };
  }
  // Whether anything about this brand's findings depends on a file (so replacing it matters).
  const stale = () => { const p = current(); return Boolean(p) && run.fp !== "" && run.fp !== fingerprint(p); };
  const forget = () => { run.perImage.clear(); run.language = null; run.languageKey = ""; run.fp = ""; clearChecks(); };
  const forgetImage = (id) => { run.perImage.delete(id); touch(); };
  return { profiles, current, active, selector, screen, runChecks, all, open, unconfirmed, running, failed, gaps, rows, milestoneRows, review, report, checks: () => checks, stale, forget, forgetImage, clear: clearChecks, importFiles, version: () => version, fingerprint: () => run.fp };
}
