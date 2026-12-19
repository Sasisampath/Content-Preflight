// Unit tests for the brand feature: the profile and its revisions, wording rules, DESIGN.md parsing,
// colour measurement, and the checks that keep a model's brand findings honest. No network, no keys.
import assert from "node:assert/strict";
import fs from "node:fs";
// The browser module is plain ES, but this package is CommonJS, so load it as an ES module from its text.
const core = await import("data:text/javascript;base64," + fs.readFileSync("frontend/brand-core.js").toString("base64"));
const { approve, blankProfile, cleanProfile, colourFindings, decisionKey, describeChange, draftFrom, fingerprint, hasLanguageRules, problems, readStore, restoreRevision, visualFindings, wordingFindings, writeStore, normalHex, overlapsWording, STORE_KEY } = core;
import { parseDesignMd, measureColors, checkBrandInspect, checkBrandExtract, checkBrandLanguage } from "./server/brand.mjs";
let n = 0;
const test = (name, fn) => { try { fn.constructor.name === "AsyncFunction" ? pending.push([name, fn]) : (fn(), n++); } catch (error) { console.error("FAIL", name, "\n", error.message); process.exitCode = 1; } };
const pending = [];
const dir = "dist/samples/brand/";
const profile = () => cleanProfile({ name: "Tidewell", colors: [{ name: "Deep Tide", role: "primary", hex: "#0B3C5D" }, { name: "Coral", role: "accent", hex: "#FF6F59" }], terms: [{ use: "members", avoid: ["customers", "users"] }, { use: "refill station", avoid: ["fountain"] }], prohibited: ["cheap", "revolutionary"], capitalization: ["Tidewell"], tone: "Plain and warm." });

// ---- profile -----------------------------------------------------------------------------------
test("HEX values are normalised and invalid ones refused", () => {
  assert.equal(normalHex("#ABC"), "#aabbcc"); assert.equal(normalHex("0B3C5D"), null); assert.equal(normalHex("#12345"), null);
  const p = profile(); p.colors.push({ name: "Bad", role: "accent", hex: "teal" });
  assert.match(problems(p).join(" "), /Bad needs a HEX value/);
});
test("a brand needs a name and at least one rule, nothing else", () => {
  assert.deepEqual(problems(blankProfile()), ["Give the brand a name.", "Add at least one rule: a logo, a colour, a term or a note."]);
  assert.deepEqual(problems(cleanProfile({ name: "Solo", tone: "Plain." })), []);
});
test("saving records a revision only when something checked has changed", () => {
  const first = approve(null, profile(), "2026-01-01T00:00:00Z");
  assert.equal(first.rev, 1); assert.equal(first.history.length, 1);
  assert.equal(approve(first, { ...first }, "2026-01-02T00:00:00Z").rev, 1);          // no change: still revision 1
  const edited = approve(first, { ...first, tone: "Plain, warm and specific." }, "2026-01-02T00:00:00Z");
  assert.equal(edited.rev, 2); assert.equal(edited.history[0].summary, "Changed tone of voice"); assert.equal(edited.history.length, 2);
  assert.notEqual(fingerprint(first), fingerprint(edited));
  const colour = approve(edited, { ...edited, colors: [...edited.colors, { name: "Kelp", role: "secondary", hex: "#1D8A6F" }] });
  assert.match(describeChange(edited, colour), /colours/);
});
test("an earlier revision's rules can be restored", () => {
  const first = approve(null, profile()), second = approve(first, { ...first, prohibited: ["cheap", "revolutionary", "game-changing"] });
  const back = restoreRevision(second, 1);
  assert.deepEqual(back.prohibited, ["cheap", "revolutionary"]); assert.equal(back.rev, 2);
});
test("a profile survives being stored and read back, and bad storage never crashes", () => {
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const saved = approve(null, profile());
  assert.equal(writeStore(storage, { profiles: [saved], selectedId: saved.id }), null);
  const back = readStore(storage);
  assert.equal(back.profiles[0].name, "Tidewell"); assert.equal(back.selectedId, saved.id); assert.equal(fingerprint(back.profiles[0]), fingerprint(saved));
  mem.set(STORE_KEY, "{not json"); assert.deepEqual(readStore(storage), { profiles: [], selectedId: "" });
  assert.match(writeStore({ setItem() { throw new Error("quota"); } }, { profiles: [], selectedId: "" }), /would not store/);
});
test("a decision made under one revision does not carry to the next", () => {
  const f = { kind: "terminology", documentId: "d1", rule: "r", observed: "customers", place: "Section 1" };
  assert.notEqual(decisionKey(fingerprint(profile()), f), decisionKey(fingerprint({ ...profile(), tone: "Different." }), f));
  assert.equal(decisionKey("x", f), decisionKey("x", { ...f }));
});

// ---- wording rules -----------------------------------------------------------------------------
const passage = (text, extra = {}) => ({ documentId: "d1", document: "notes.txt", place: "Section 1", text, ...extra });
test("prohibited phrases, avoided terms and misspelt names are found by exact rules", () => {
  const found = wordingFindings(profile(), [passage("Tide Well launches our revolutionary refill fountains. Every customer gets a free refill.")]);
  assert.deepEqual(found.map((f) => f.kind).sort(), ["capitalization", "prohibited", "terminology", "terminology"]);
  const term = found.find((f) => f.matched === "customer");
  assert.equal(term.replacement, "member"); assert.match(term.suggestion, /Every member gets a free refill/);
  assert.equal(found.find((f) => f.kind === "capitalization").replacement, "Tidewell");
});
test("plurals and capital letters are matched; longer words are not", () => {
  const found = wordingFindings(profile(), [passage("Customers love it. Cheapest ever. The cheap option. A fountainhead.")]);
  assert.deepEqual(found.map((f) => f.matched).sort(), ["Customers", "cheap"]);
  assert.equal(found.find((f) => f.matched === "Customers").replacement, "Members");
});
test("correct wording produces no findings", () => {
  assert.deepEqual(wordingFindings(profile(), [passage("Tidewell members get one free refill at every refill station each day.")]), []);
});
test("a name inside a picture is not held to its spelling, because it is usually the logo", () => {
  assert.deepEqual(wordingFindings(profile(), [passage("tidewell", { fromImage: true }), passage("TIDE WELL", { fromImage: true })]), []);
  assert.equal(wordingFindings(profile(), [passage("tidewell")]).length, 1);
});
test("an AI finding that repeats an exact finding is dropped", () => {
  const exact = wordingFindings(profile(), [passage("Every customer gets a refill.")]);
  assert.equal(overlapsWording({ quote: "customer", documentId: "d1", place: "Section 1" }, exact), true);
  assert.equal(overlapsWording({ quote: "gets a refill", documentId: "d1", place: "Section 1" }, exact), false);
});
test("language rules are detected", () => { assert.equal(hasLanguageRules(blankProfile("x")), false); assert.equal(hasLanguageRules(profile()), true); });

// ---- findings ----------------------------------------------------------------------------------
test("a logo that is a different mark becomes a finding; a matching logo and an unclear one do not mislead", () => {
  const meta = { documentId: "i1", document: "poster.png" };
  const bad = visualFindings({ logo: { verdict: "different", box: [10, 10, 100, 300], observed: "A green hexagon", differences: ["Different symbol"], approvedIndex: 1 }, issues: [] }, meta);
  assert.equal(bad.length, 1); assert.equal(bad[0].unconfirmed, false); assert.equal(bad[0].evidence.type, "logo");
  assert.deepEqual(visualFindings({ logo: { verdict: "matches", box: [1, 1, 50, 50] }, issues: [] }, meta), []);
  const unclear = visualFindings({ logo: { verdict: "unclear" }, issues: [] }, meta);
  assert.equal(unclear[0].unconfirmed, true); assert.match(unclear[0].explanation, /not a pass/);
});
test("a typeface remark is only ever an unconfirmed impression", () => {
  const out = visualFindings({ logo: { verdict: "matches" }, issues: [{ rule: "Use Helvetica Neue", observed: "Looks like a rounded sans", aspect: "typography style", box: null, unconfirmed: true }] }, { documentId: "i", document: "a.png" });
  assert.equal(out[0].kind, "typography"); assert.equal(out[0].unconfirmed, true); assert.match(out[0].explanation, /cannot be identified/);
});
test("colour findings carry only measured values", () => {
  const f = colourFindings({ tolerance: 10, violations: [{ hex: "#8e24aa", share: 0.024, regions: [[1, 2, 30, 40]], nearest: { name: "Deep Tide", hex: "#0b3c5d", deltaE: 28.8 } }] }, { documentId: "i", document: "a.png" });
  assert.equal(f.length, 1); assert.equal(f[0].source, "measured"); assert.match(f[0].observed, /#8E24AA covers 2\.4%/); assert.deepEqual(f[0].evidence.regions, [[1, 2, 30, 40]]);
});
test("a draft from a DESIGN.md and extracted rules keeps both and approves nothing", () => {
  const d = draftFrom({ design: { name: "Tidewell", colors: [{ name: "primary", hex: "#0b3c5d" }, { name: "accent", hex: "#ff6f59" }], typography: [{ name: "h1", fontFamily: "Helvetica Neue" }, { name: "body-md", fontFamily: "Inter" }] }, extracted: { name: "", tone: "Plain.", terms: [{ use: "members", avoid: ["customers"], note: "" }], colors: [{ name: "Coral", role: "accent", hex: "#FF6F59" }], prohibited: ["cheap"], capitalization: ["Tidewell"], headingFonts: [], bodyFonts: [] } });
  assert.equal(d.name, "Tidewell"); assert.equal(d.colors.length, 2); assert.deepEqual(d.headingFonts, ["Helvetica Neue"]); assert.deepEqual(d.bodyFonts, ["Inter"]); assert.equal(d.rev, 0);
});

// ---- server: DESIGN.md, colours, and the checks on model output --------------------------------
test("a valid DESIGN.md is read by Google's parser", () => {
  const r = parseDesignMd(fs.readFileSync(dir + "tidewell-DESIGN.md", "utf8"));
  assert.equal(r.ok, true); assert.equal(r.name, "Tidewell"); assert.deepEqual(r.colors.map((c) => c.hex), ["#0b3c5d", "#f2f7f8", "#1d8a6f", "#ff6f59"]);
  assert.equal(r.typography[0].fontFamily, "Helvetica Neue"); assert.match(r.prose, /members/);
});
test("files that are not DESIGN.md are refused with a reason, not a crash", () => {
  assert.equal(parseDesignMd("# Brand notes\nUse blue.").ok, false);
  assert.match(parseDesignMd("---\nname: X\n---\nhello").problem, /No design tokens/);
  assert.equal(parseDesignMd("---\ncolors: [unclosed\n---").ok, false);
  assert.throws(() => parseDesignMd("a".repeat(400_001)), /too large/);
});
test("brand inspection keeps a region only when valid, drops colour talk, subjective and weak remarks", () => {
  const rules = "Use the logo exactly as supplied. Place it top left. Never stretch it.";
  const r = checkBrandInspect({ logoVerdict: "different", logoBox: [10, 10, 100, 300], observed: "hexagon", approvedIndex: 1, differences: ["symbol"], notes: "",
    issues: [
      { rule: "Place it top left.", observed: "The logo sits bottom right.", aspect: "logo placement", box: [800, 700, 900, 950], confidence: "high" },
      { rule: "Place it top left.", observed: "Maybe a bit off", aspect: "layout", box: [1, 1, 50, 50], confidence: "medium" },
      { rule: "Place it top left.", observed: "The button colour is purple", aspect: "other", box: [1, 1, 50, 50], confidence: "high" },
      { rule: "Always use bright pink", observed: "It is blue", aspect: "layout", box: [1, 1, 50, 50], confidence: "high" },
      { rule: "Never stretch it.", observed: "Looks like a rounded sans", aspect: "typography style", box: [], confidence: "low" },
    ] }, { logoCount: 1, rules });
  assert.equal(r.logo.verdict, "different"); assert.deepEqual(r.logo.box, [10, 10, 100, 300]);
  assert.deepEqual(r.issues.map((i) => i.aspect), ["logo placement", "typography style"]);
  assert.equal(r.issues[1].unconfirmed, true); assert.equal(r.dropped.length, 3);
  assert.equal(checkBrandInspect({ logoVerdict: "absent", logoBox: [1, 1, 99, 99], issues: [] }, { logoCount: 1 }).logo.box, null); // no region invented for a missing logo
  assert.equal(checkBrandInspect({ logoVerdict: "nonsense" }, { logoCount: 1 }).logo.verdict, "unclear");
});
test("an extracted rule must be in the guide's own text", () => {
  const text = "We say members, not customers. Never say cheap. Our colour is #0B3C5D. The name is Tidewell. Headlines use Helvetica Neue.";
  const r = checkBrandExtract({ name: "Tidewell", tone: "Plain", terms: [{ use: "members", avoid: ["customers", "clients"], note: "" }], prohibited: ["cheap", "luxurious"], capitalization: ["Tidewell"], headingFonts: ["Helvetica Neue", "Comic Sans"], bodyFonts: [],
    colors: [{ name: "Tide", role: "primary", hex: "#0B3C5D" }, { name: "Made up", role: "accent", hex: "#123456" }], logoRules: "", designRules: "" }, text);
  assert.deepEqual(r.terms[0].avoid, ["customers"]); assert.deepEqual(r.prohibited, ["cheap"]); assert.deepEqual(r.headingFonts, ["Helvetica Neue"]); assert.deepEqual(r.colors.map((c) => c.hex), ["#0b3c5d"]);
  assert.ok(r.dropped.length >= 4);
});
test("a language finding needs a real quote and a written rule", () => {
  const p = profile(), passages = [{ id: "bp0", document: "n.txt", place: "S1", text: "Our revolutionary stations are the cheapest." }];
  const rule = 'Never say "revolutionary"';
  const r = checkBrandLanguage({ findings: [
    { passageId: "bp0", kind: "tone", rule, quote: "revolutionary", explanation: "Hype.", suggestion: "new" },
    { passageId: "bp0", kind: "tone", rule, quote: "world-class", explanation: "Not in the text.", suggestion: "" },
    { passageId: "bp0", kind: "tone", rule: "Always rhyme", quote: "cheapest", explanation: "Invented rule.", suggestion: "" },
    { passageId: "bp9", kind: "tone", rule, quote: "revolutionary", explanation: "No such passage.", suggestion: "" },
    { passageId: "bp0", kind: "terminology", rule, quote: "revolutionary", explanation: "Adds a figure.", suggestion: "a 100% better" },
  ] }, passages, p);
  assert.equal(r.kept.length, 2); assert.equal(r.kept[1].suggestion, ""); assert.equal(r.dropped.length, 3);
});
pending.push(["colour measurement finds an off-palette accent, ignores a correct poster, and refuses a photograph's pixels", async () => {
  const palette = parseDesignMd(fs.readFileSync(dir + "tidewell-DESIGN.md", "utf8")).colors;
  const read = (f) => ({ mimeType: "image/png", dataBase64: fs.readFileSync(dir + f).toString("base64") });
  assert.deepEqual((await measureColors(read("poster-correct.png"), palette)).violations, []);
  assert.deepEqual((await measureColors(read("poster-wrong-logo.png"), palette)).violations, []);
  const bad = await measureColors(read("poster-wrong-accent.png"), palette);
  assert.equal(bad.violations.length, 1); assert.equal(bad.violations[0].hex, "#8e24aa"); assert.ok(bad.violations[0].regions.length >= 2); assert.ok(bad.violations[0].nearest.deltaE > 10);
  const strict = await measureColors(read("poster-correct.png"), [{ name: "Only coral", hex: "#ff6f59" }], 10);
  assert.ok(strict.violations.length > 0); // against a different palette the same poster is off-palette: it is the palette that decides
  // A noisy gradient photograph: pixels are not judged.
  const sharp = (await import("sharp")).default, w = 300, h = 300, raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) * 127;
  const photo = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  const m = await measureColors({ mimeType: "image/png", dataBase64: photo.toString("base64") }, palette);
  assert.equal(m.photographic, true); assert.deepEqual(m.violations, []);
  await assert.rejects(measureColors({ mimeType: "image/gif", dataBase64: "AAAA" }, palette), /PNG, JPEG or WebP/);
  await assert.rejects(measureColors(read("poster-correct.png"), []), /no approved colours/);
}]);
for (const [name, fn] of pending) { try { await fn(); n++; } catch (error) { console.error("FAIL", name, "\n", error.message); process.exitCode = 1; } }
console.log(process.exitCode ? "brand tests FAILED" : n + " brand assertions passed");
