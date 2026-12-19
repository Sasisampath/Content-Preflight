// Brand guidelines, the parts that need no page: the profile, its storage and revisions, and the
// deterministic checks on wording. Pure functions, unit-tested in Node (test-brand.mjs).
const squash = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
export const STORE_KEY = "preflight.brand.v1";
export const LIMITS = { logos: 6, logoSide: 640, history: 12, colors: 24, terms: 60 };

export const normalHex = (value) => {
  const raw = squash(value).toLowerCase();
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(raw)) return null;
  return raw.length === 4 ? "#" + [...raw.slice(1)].map((c) => c + c).join("") : raw;
};
const uid = (prefix) => prefix + Math.random().toString(36).slice(2, 9);

export function blankProfile(name = "") {
  return { id: uid("brand_"), name, logos: [], logoRules: "", colors: [], tolerance: 10, headingFonts: [], bodyFonts: [], altFonts: [], tone: "", terms: [], prohibited: [], capitalization: [], designRules: "", rev: 0, savedAt: null, history: [] };
}
const lines = (value) => (Array.isArray(value) ? value : String(value ?? "").split(/\n|,/)).map(squash).filter(Boolean);
/** Whatever was stored or typed, made into a well-formed profile. */
export function cleanProfile(input) {
  const base = blankProfile(), p = { ...base, ...(input ?? {}) };
  p.name = squash(p.name).slice(0, 80);
  p.logos = (Array.isArray(p.logos) ? p.logos : []).filter((l) => l && /^data:image\/(png|jpeg|webp);base64,/.test(l.dataUrl || "")).slice(0, LIMITS.logos).map((l) => ({ id: l.id || uid("logo_"), name: squash(l.name).slice(0, 80) || "Logo", role: l.role === "variation" ? "variation" : "primary", dataUrl: l.dataUrl }));
  p.colors = (Array.isArray(p.colors) ? p.colors : []).slice(0, LIMITS.colors).map((c) => ({ id: c.id || uid("color_"), name: squash(c.name).slice(0, 40), role: ["primary", "secondary", "accent"].includes(c.role) ? c.role : "secondary", hex: String(c.hex ?? "").trim() }));
  p.terms = (Array.isArray(p.terms) ? p.terms : []).slice(0, LIMITS.terms).map((t) => ({ use: squash(t.use), avoid: lines(t.avoid), note: squash(t.note) })).filter((t) => t.use || t.avoid.length);
  p.headingFonts = lines(p.headingFonts); p.bodyFonts = lines(p.bodyFonts); p.altFonts = lines(p.altFonts);
  p.prohibited = lines(p.prohibited); p.capitalization = lines(p.capitalization);
  p.tone = squash(p.tone).slice(0, 800); p.logoRules = String(p.logoRules ?? "").trim().slice(0, 2000); p.designRules = String(p.designRules ?? "").trim().slice(0, 3000);
  p.tolerance = Math.min(40, Math.max(2, Number(p.tolerance) || 10));
  p.rev = Number(p.rev) || 0; p.savedAt = p.savedAt || null;
  p.history = (Array.isArray(p.history) ? p.history : []).slice(0, LIMITS.history);
  return p;
}
/** What must be fixed before this profile may be saved. Missing optional parts are not problems. */
export function problems(profile) {
  const list = [];
  if (!squash(profile.name)) list.push("Give the brand a name.");
  for (const c of profile.colors) if (!normalHex(c.hex)) list.push((c.name || "A colour") + " needs a HEX value such as #1F4D3A.");
  const seen = new Set();
  for (const c of profile.colors) { const hex = normalHex(c.hex); if (hex && seen.has(hex)) list.push(hex + " is listed twice."); if (hex) seen.add(hex); }
  if (!profile.colors.length && !profile.logos.length && !profile.tone && !profile.terms.length && !profile.prohibited.length && !profile.capitalization.length && !profile.designRules && !profile.logoRules) list.push("Add at least one rule: a logo, a colour, a term or a note.");
  return list;
}
// The part of a profile that decides what is checked. A change in it changes the profile's fingerprint.
export function fingerprint(profile) {
  const p = cleanProfile(profile);
  const body = JSON.stringify([p.name, p.logos.map((l) => [l.role, l.dataUrl.length, l.dataUrl.slice(-48)]), p.logoRules, p.colors.map((c) => [normalHex(c.hex), c.role]), p.tolerance, p.headingFonts, p.bodyFonts, p.altFonts, p.tone, p.terms, p.prohibited, p.capitalization, p.designRules]);
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) { h ^= body.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const SECTIONS = [["logos", "logos"], ["logoRules", "logo rules"], ["colors", "colours"], ["tolerance", "colour tolerance"], ["headingFonts", "fonts"], ["bodyFonts", "fonts"], ["altFonts", "fonts"], ["tone", "tone of voice"], ["terms", "terminology"], ["prohibited", "prohibited phrases"], ["capitalization", "capitalisation"], ["designRules", "design rules"], ["name", "name"]];
export function describeChange(before, after) {
  if (!before) return "First version";
  const was = cleanProfile(before), now = cleanProfile(after), names = [];
  const flat = (p, key) => JSON.stringify(key === "logos" ? p.logos.map((l) => [l.role, l.dataUrl.length, l.dataUrl.slice(-48)]) : p[key]);
  for (const [key, label] of SECTIONS) if (flat(was, key) !== flat(now, key) && !names.includes(label)) names.push(label);
  return names.length ? "Changed " + names.join(", ") : "No change to the rules";
}
// A revision keeps the rules but not the logo pictures, so history stays small enough for local storage.
const snapshot = (p) => { const { history, logos, ...rest } = p; return { ...rest, logos: logos.map((l) => ({ id: l.id, name: l.name, role: l.role })) }; };
/** Save a profile: a new revision is recorded only when something that is checked has changed. */
export function approve(previous, draft, now = new Date().toISOString()) {
  const next = cleanProfile(draft);
  if (!previous) { next.rev = 1; next.savedAt = now; next.history = [{ rev: 1, at: now, summary: "First version", snapshot: snapshot(next) }]; return next; }
  const old = cleanProfile(previous);
  if (fingerprint(old) === fingerprint(next)) return { ...old, name: next.name };
  next.rev = old.rev + 1; next.savedAt = now;
  next.history = [{ rev: next.rev, at: now, summary: describeChange(old, next), snapshot: snapshot(next) }, ...old.history].slice(0, LIMITS.history);
  return next;
}
export function restoreRevision(current, rev) {
  const entry = current.history.find((h) => h.rev === rev);
  if (!entry) return null;
  const keep = new Map(current.logos.map((l) => [l.id, l]));
  return cleanProfile({ ...entry.snapshot, id: current.id, rev: current.rev, savedAt: current.savedAt, history: current.history, logos: entry.snapshot.logos.map((l) => keep.get(l.id)).filter(Boolean) });
}

// ---- Local storage ------------------------------------------------------------------------------
export function readStore(storage) {
  try {
    const raw = JSON.parse(storage.getItem(STORE_KEY) || "null");
    if (raw && Array.isArray(raw.profiles)) return { profiles: raw.profiles.map(cleanProfile).filter((p) => p.name && p.rev > 0), selectedId: raw.selectedId || "" };
  } catch { /* unreadable: start empty, never crash */ }
  return { profiles: [], selectedId: "" };
}
export function writeStore(storage, store) {
  try { storage.setItem(STORE_KEY, JSON.stringify({ v: 1, profiles: store.profiles, selectedId: store.selectedId })); return null; }
  catch { return "Your browser would not store this brand (storage is full or blocked). Remove a logo or an old brand and try again."; }
}

// ---- Wording rules ------------------------------------------------------------------------------
const WORD = "\\p{L}\\p{N}";
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The sentence around a position, trimmed, with the matched span's offset inside it. */
export function sentenceAround(text, start, end) {
  let s = start, e = end;
  while (s > 0 && !/[.!?\n]/.test(text[s - 1])) s--;
  while (e < text.length && !/[.!?\n]/.test(text[e])) e++;
  if (e < text.length && /[.!?]/.test(text[e])) e++;
  const raw = text.slice(s, e), lead = raw.length - raw.trimStart().length, trimmed = raw.trim();
  return { sentence: trimmed, at: start - s - lead };
}
function adapt(replacement, matched) {
  if (matched === matched.toUpperCase() && matched.length > 1) return replacement.toUpperCase();
  if (matched[0] === matched[0].toUpperCase() && matched[0] !== matched[0].toLowerCase()) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}
/**
 * Exact wording rules, applied to every passage. Nothing here is a model: a prohibited phrase, a term
 * to avoid and a name written the wrong way are found by matching, and each finding quotes the words.
 * passages: [{ documentId, document, place, text }]
 */
export function wordingFindings(profile, passages) {
  const p = cleanProfile(profile), found = [];
  const add = (passage, kind, rule, match, suggestionFor) => {
    const start = match.index, matched = match[0], { sentence, at } = sentenceAround(passage.text, start, start + matched.length);
    if (found.some((f) => f.documentId === passage.documentId && f.place === passage.place && f.sentence === sentence && f.matched.toLowerCase() === matched.toLowerCase())) return;
    const replacement = suggestionFor ? suggestionFor(matched) : "";
    found.push({ kind, rule, matched, sentence, at, documentId: passage.documentId, document: passage.document, place: passage.place, imageId: passage.imageId, suggestion: replacement ? sentence.slice(0, at) + replacement + sentence.slice(at + matched.length) : "", replacement });
  };
  for (const passage of passages) {
    for (const phrase of p.prohibited) {
      const re = new RegExp("(?<![" + WORD + "])" + escapeRegex(phrase).replace(/\s+/g, "\\s+") + "(?![" + WORD + "])", "giu");
      for (const m of passage.text.matchAll(re)) add(passage, "prohibited", 'Never say "' + phrase + '"', m, null);
    }
    for (const term of p.terms) for (const avoid of term.avoid) {
      // "customers" also finds "customer", and "fountain" also finds "fountains".
      const stem = avoid.length > 3 && /[^s]s$/i.test(avoid) ? avoid.slice(0, -1) : avoid;
      const re = new RegExp("(?<![" + WORD + "])" + escapeRegex(stem).replace(/\s+/g, "\\s+") + "(?:e?s)?(?![" + WORD + "])", "giu");
      for (const m of passage.text.matchAll(re)) {
        // Keep the number of the word that was found: "customer" -> "member", "customers" -> "members".
        const foundPlural = /[^s]s$/i.test(m[0]), usePlural = /[^s]s$/i.test(term.use);
        const fit = (use) => (foundPlural && !usePlural ? use + "s" : !foundPlural && usePlural && use.length > 3 ? use.slice(0, -1) : use);
        add(passage, "terminology", 'Use "' + term.use + '", not "' + avoid + '"', m, term.use ? (matched) => adapt(fit(term.use), matched) : null);
      }
    }
    for (const name of p.capitalization) {
      if (name.replace(/\s/g, "").length < 4) continue;
      // The name with optional spaces or hyphens between its letters: "Tide Well" and "TideWell" are "Tidewell" written wrongly.
      const pattern = [...name.replace(/[\s-]/g, "")].map((c) => escapeRegex(c)).join("[\\s-]?");
      for (const m of passage.text.matchAll(new RegExp("(?<![" + WORD + "])" + pattern + "(?![" + WORD + "])", "giu"))) {
        // Inside a picture a name is usually the logo's own lettering, and the logo has its own check. Only typed text is held to the spelling.
        if (passage.fromImage) continue;
        if (m[0] !== name) add(passage, "capitalization", 'Write the name exactly as "' + name + '"', m, () => name);
      }
    }
  }
  return found;
}
/** Does a finding overlap one already found by an exact rule? Then the rule's version stands alone. */
export function overlapsWording(ai, exact) {
  const q = squash(ai.quote).toLowerCase();
  return exact.some((f) => f.documentId === ai.documentId && f.place === ai.place && (q.includes(f.matched.toLowerCase()) || f.matched.toLowerCase().includes(q)));
}

// ---- What the models are told about a profile ---------------------------------------------------
/** The written visual rules shown to Gemini; a model may only cite one of these lines. */
export function visualRuleText(profile) {
  const p = cleanProfile(profile), out = [];
  if (p.logoRules) out.push(p.logoRules);
  if (p.designRules) out.push(p.designRules);
  if (p.colors.length) out.push("Approved colours: " + p.colors.map((c) => (c.name ? c.name + " " : "") + normalHex(c.hex)).join(", ") + ". Only these accents may be used.");
  return out.join("\n");
}
export const languageProfile = (profile) => { const p = cleanProfile(profile); return { tone: p.tone, terms: p.terms, prohibited: p.prohibited, capitalization: p.capitalization }; };
export const hasLanguageRules = (profile) => { const p = languageProfile(profile); return Boolean(p.tone || p.terms.length || p.prohibited.length || p.capitalization.length); };

// ---- From a model's draft to an editable profile -------------------------------------------------
/** A draft made from an imported guide. It is not saved or used until the person approves it. */
export function draftFrom({ name = "", design = null, extracted = null, logos = [] }) {
  const p = blankProfile(squash(extracted?.name) || squash(design?.name) || name);
  const palette = new Map();
  const roles = ["primary", "secondary", "accent"];
  for (const c of design?.colors ?? []) palette.set(c.hex, { name: c.name, role: /accent|tertiary/i.test(c.name) ? "accent" : /second/i.test(c.name) ? "secondary" : roles.includes(c.name) ? c.name : "primary", hex: c.hex });
  for (const c of extracted?.colors ?? []) { const hex = normalHex(c.hex); if (hex && !palette.has(hex)) palette.set(hex, { name: c.name, role: c.role, hex }); }
  p.colors = [...palette.values()].map((c) => ({ id: uid("color_"), ...c }));
  const fonts = (kind) => [...new Set([...(design?.typography ?? []).filter((t) => (kind === "heading" ? /^(h\d|display|headline|title)/i.test(t.name) : !/^(h\d|display|headline|title)/i.test(t.name))).map((t) => t.fontFamily), ...(extracted?.[kind + "Fonts"] ?? [])])];
  p.headingFonts = fonts("heading"); p.bodyFonts = fonts("body");
  if (extracted) {
    p.tone = extracted.tone ?? ""; p.terms = extracted.terms ?? []; p.prohibited = extracted.prohibited ?? []; p.capitalization = extracted.capitalization ?? [];
    p.logoRules = extracted.logoRules ?? ""; p.designRules = extracted.designRules ?? "";
  }
  p.logos = logos;
  return cleanProfile(p);
}

// ---- Findings -----------------------------------------------------------------------------------
let counter = 0;
const stamp = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0; return h.toString(36); };
/** The key a reviewer's decision is stored under. It includes the profile fingerprint, so a changed
 *  guideline never inherits a decision made against the old one. */
export const decisionKey = (fp, finding) => "b|" + fp + "|" + finding.kind + "|" + finding.documentId + "|" + stamp(finding.rule + "|" + finding.observed + "|" + (finding.place ?? ""));
export function finding(fields) {
  return { id: "bf" + ++counter, source: "rule", unconfirmed: false, evidence: null, explanation: "", resolution: "", place: "", ...fields };
}
/** Colour findings from a measurement. Only what the pixels showed: no guess, no model. */
export function colourFindings(measure, { documentId, document }) {
  return (measure?.violations ?? []).map((v) => finding({
    kind: "colour", source: "measured", documentId, document, title: "Colour not in the approved palette",
    rule: "Approved colours only; accents outside the palette are not allowed (tolerance ΔE " + measure.tolerance + ")",
    observed: v.hex.toUpperCase() + " covers " + (v.share * 100).toFixed(1) + "% of the image. The closest approved colour is " + v.nearest.name + " " + v.nearest.hex.toUpperCase() + " (ΔE " + v.nearest.deltaE + ").",
    evidence: { type: "colour", hex: v.hex, share: v.share, regions: v.regions ?? [], nearest: v.nearest },
    explanation: "Measured from the pixels. This colour is a flat, saturated area, not a photograph, and it is further from every approved colour than the tolerance allows.",
    resolution: "Recolour those areas with " + v.nearest.name + " " + v.nearest.hex.toUpperCase() + " or another approved colour, then replace the asset and re-check. If this colour is intended, add it to the brand's palette or accept the difference.",
  }));
}
/** Logo and visual findings from Gemini's inspection (already filtered by the server). */
export function visualFindings(inspect, { documentId, document }) {
  const out = [], logo = inspect?.logo, by = inspect?.provider === "OpenAI" ? "OpenAI (standing in for Gemini)" : "Gemini";
  const source = inspect?.fallbackFor ? "ai-fallback" : "ai-gemini";
  if (logo && ["modified", "different", "absent"].includes(logo.verdict)) {
    out.push(finding({
      kind: "logo", source, documentId, document, unconfirmed: false,
      title: logo.verdict === "different" ? "A different logo is used" : logo.verdict === "modified" ? "The logo has been altered" : "No logo found",
      rule: "Use the approved logo exactly as supplied",
      observed: logo.verdict === "absent" ? "No logo was found in this image." : logo.observed || "The logo in this image differs from the approved one.",
      evidence: { type: "logo", box: logo.box, approvedIndex: logo.approvedIndex, differences: logo.differences },
      explanation: (logo.differences ?? []).join(" ") || (logo.verdict === "absent" ? "If this asset should carry the logo it is missing; if not, accept the difference." : ""),
      resolution: logo.verdict === "absent" ? "Add the approved logo, or accept this difference if the asset is not meant to carry it." : "Replace the logo with the approved file, unaltered, then replace the asset and re-check.",
      provider: by,
    }));
  }
  if (logo?.verdict === "unclear") out.push(finding({ kind: "logo", source, documentId, document, unconfirmed: true, title: "Logo could not be confirmed",
    rule: "Use the approved logo exactly as supplied", observed: "The logo could not be judged in this image (too small, cropped or unclear).", evidence: null,
    explanation: "This is not a pass: the logo was not confirmed.", resolution: "Use a larger or clearer image, or accept this if the logo is not expected here.", provider: by }));
  for (const issue of inspect?.issues ?? []) {
    // A remark about the logo itself is already part of the logo finding.
    if (["modified", "different"].includes(logo?.verdict) && /logo/i.test(issue.rule + " " + issue.observed)) continue;
    out.push(finding({
      kind: issue.aspect === "typography style" ? "typography" : "layout", source, documentId, document, unconfirmed: Boolean(issue.unconfirmed),
      title: issue.aspect === "typography style" ? "Typeface style: not confirmed" : "Visible departure from a design rule",
      rule: issue.rule, observed: issue.observed, evidence: issue.box ? { type: "region", box: issue.box } : null,
      explanation: issue.aspect === "typography style" ? "Fonts cannot be identified from a flattened image. This is a visual impression only and is not confirmed." : "Gemini saw this in the image and judged it against the written rule.",
      resolution: "Review the asset against the rule and correct it, or accept the difference.", provider: by,
    }));
  }
  return out;
}
export function wordingToFinding(f) {
  const labels = { prohibited: "Prohibited phrase", terminology: "Terminology", capitalization: "Name written differently" };
  return finding({
    kind: f.kind, source: "rule", documentId: f.documentId, imageId: f.imageId, document: f.document, place: f.place, title: labels[f.kind] ?? "Wording",
    rule: f.rule, observed: f.matched, evidence: { type: "text", sentence: f.sentence, matched: f.matched, at: f.at },
    explanation: "Found by an exact match against the written rule; no model took part.",
    resolution: f.replacement ? "Replace “" + f.matched + "” with “" + f.replacement + "”." : "Remove or reword this phrase.", suggestion: f.suggestion,
  });
}
export function languageToFinding(item, passage) {
  return finding({
    kind: item.kind, source: "ai-openai", documentId: passage.documentId, imageId: passage.imageId, document: passage.document, place: passage.place,
    title: item.kind === "tone" ? "Tone of voice" : item.kind === "terminology" ? "Terminology" : "Brand language",
    rule: item.rule, observed: item.quote, evidence: { type: "text", sentence: passage.text, matched: item.quote, at: passage.text.toLowerCase().indexOf(item.quote.toLowerCase()) },
    explanation: item.explanation, resolution: item.suggestion ? "Consider “" + item.suggestion + "” instead of “" + item.quote + "”." : "Reword this to follow the rule.", suggestion: item.suggestion ? passage.text.replace(new RegExp(escapeRegex(item.quote), "i"), item.suggestion) : "",
  });
}
