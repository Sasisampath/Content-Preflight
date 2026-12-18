/*
 * Pip — the sprite mascot used across Content Preflight.
 *
 * Artwork: the "cube" character from Page Mascot, two unmodified 3×3 sprite sheets
 * (nine head directions, nine expressions). This is flat sprite art, not a 3D model.
 *
 * Runtime: a framework-free adaptation of Page Mascot's `mascot.tsx`
 * (https://github.com/nilbuild/page-mascot, MIT License, Copyright (c) 2026 Kamran Ahmed).
 * Kept from the original: the sheet layout, the cursor-angle sectors with hysteresis and a dead zone,
 * the two stacked layers, and the squash keyframes. Added here: named states driven by the application,
 * blinking, gaze sequences, and looking toward a page element. See ../../brand/pip/LICENSE.
 */
const DIRECTIONS = ["up-left", "up", "up-right", "left", "center", "right", "down-left", "down", "down-right"];
const REACTIONS = ["blink", "heart", "sparkle", "surprised", "wink", "bashful", "sleepy", "dizzy", "delighted"];
// Clockwise from the right, matching atan2 with y pointing down.
const CLOCKWISE = ["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"];
const SECTOR = (Math.PI * 2) / CLOCKWISE.length, HYSTERESIS = 0.12, DEAD_ZONE = 70;
const SQUASH = [
  { transform: "scale(1, 1)", easing: "ease-in" },
  { transform: "scale(1.10, 0.86)", offset: 0.18, easing: "ease-out" },
  { transform: "scale(0.95, 1.08)", offset: 0.45, easing: "ease-in-out" },
  { transform: "scale(1.03, 0.97)", offset: 0.72, easing: "ease-in-out" },
  { transform: "scale(1, 1)" },
];
const HOP = [
  { transform: "translateY(0) scale(1, 1)", easing: "ease-in" },
  { transform: "translateY(0) scale(1.08, 0.9)", offset: 0.16, easing: "ease-out" },
  { transform: "translateY(-16%) scale(0.96, 1.06)", offset: 0.46, easing: "ease-in" },
  { transform: "translateY(0) scale(1.06, 0.93)", offset: 0.74, easing: "ease-out" },
  { transform: "translateY(0) scale(1, 1)" },
];
const RECOIL = [
  { transform: "translateY(0) rotate(0)", easing: "ease-out" },
  { transform: "translateY(-6%) rotate(-5deg) scale(1.04)", offset: 0.25, easing: "ease-in-out" },
  { transform: "translateY(0) rotate(2deg)", offset: 0.6, easing: "ease-in-out" },
  { transform: "translateY(0) rotate(0)" },
];
const WOBBLE = [
  { transform: "rotate(0)" }, { transform: "rotate(-6deg)", offset: 0.25 }, { transform: "rotate(5deg)", offset: 0.55 }, { transform: "rotate(-2deg)", offset: 0.8 }, { transform: "rotate(0)" },
];
const NOD = [
  { transform: "translateY(0)" }, { transform: "translateY(5%)", offset: 0.35, easing: "ease-out" }, { transform: "translateY(0)" },
];

/**
 * What each named state does. Every state uses only cells that exist on the two sheets.
 *   enter   — expressions shown once on entering, [reaction, milliseconds] pairs
 *   motion  — a one-shot body movement on entering
 *   gaze    — a slow sequence of head directions while the state lasts ([direction, milliseconds])
 *   rest    — where the head settles when there is no sequence and the cursor is not being followed
 *   follow  — whether the head follows the cursor
 *   pose    — a CSS class for the standing posture (tilt, lean)
 */
export const STATES = {
  idle: { follow: true },
  welcome: { enter: [["delighted", 950], ["blink", 120]], motion: HOP, follow: true },
  curious: { follow: true, pose: "tilt", rest: "up-right" },
  ack: { enter: [["sparkle", 850]], motion: SQUASH, follow: true },
  inspecting: { gaze: [["down-left", 620], ["down", 520], ["down-right", 620], ["down", 520]], pose: "lean" },
  scanning: { gaze: [["left", 420], ["center", 300], ["right", 420], ["center", 300]] },
  thinking: { gaze: [["up-left", 1300], ["up", 1100], ["up-right", 1300], ["up", 900]], pose: "tilt" },
  surprised: { enter: [["surprised", 1100]], motion: RECOIL, follow: true, pose: "concern" },
  concerned: { rest: "down", follow: true, pose: "concern" },
  evidence: { follow: false, rest: "right", pose: "lean" },
  awaiting: { follow: true, calm: true },
  positive: { enter: [["bashful", 900]], motion: NOD, follow: true },
  celebrate: { enter: [["wink", 700], ["heart", 800], ["delighted", 900]], motion: HOP, repeat: 2, follow: true },
  uncertain: { enter: [["dizzy", 1200]], motion: WOBBLE, follow: true, pose: "tilt" },
  error: { enter: [["surprised", 600], ["dizzy", 900]], motion: WOBBLE, follow: true, pose: "concern" },
  sleepy: { enter: [["sleepy", 2000]], follow: false, calm: true },
};
export const SHEETS = { directions: new URL("../../brand/pip/cube-directions.webp", import.meta.url).href, reactions: new URL("../../brand/pip/cube-reactions.webp", import.meta.url).href };

let stylesReady = false;
function styles() {
  if (stylesReady) return;
  stylesReady = true;
  const sheet = document.createElement("style");
  sheet.textContent = `
.pip-sprite{position:relative;display:block;flex:none;width:var(--pip-size,96px);height:var(--pip-size,96px);padding:0;border:0;background:transparent;appearance:none;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;border-radius:16px}
.pip-sprite:focus-visible{outline:2px solid #ED1761;outline-offset:2px}
.pip-sprite .pip-float,.pip-sprite .pip-pose,.pip-sprite .pip-body{position:absolute;inset:0;display:block}
.pip-sprite .pip-body{transform-origin:50% 78%}
.pip-sprite .pip-pose{transform-origin:50% 80%;transition:transform .5s cubic-bezier(.2,.8,.2,1)}
.pip-sprite .pip-layer{position:absolute;inset:0;background-size:300% 300%;background-repeat:no-repeat;transition:opacity .09s linear}
.pip-sprite[data-pose="tilt"] .pip-pose{transform:rotate(-5deg)}
.pip-sprite[data-pose="lean"] .pip-pose{transform:translateY(3%) rotate(2deg)}
.pip-sprite[data-pose="concern"] .pip-pose{transform:translateY(2%) rotate(-2deg)}
@media (prefers-reduced-motion:no-preference){
  .pip-sprite .pip-float{animation:pip-float 4.6s ease-in-out infinite}
  .pip-sprite .pip-breathe{position:absolute;inset:0;display:block;transform-origin:50% 90%;animation:pip-breathe 3.4s ease-in-out infinite}
  .pip-sprite[data-calm="true"] .pip-float{animation-duration:7s}
  .pip-sprite[data-busy="true"] .pip-float{animation-duration:2.6s}
}
.pip-sprite .pip-breathe{position:absolute;inset:0;display:block}
@keyframes pip-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3.5%)}}
@keyframes pip-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.012,1.022)}}
`;
  document.head.append(sheet);
  // Fetch both sheets up front so the first reaction never flickers.
  for (const url of Object.values(SHEETS)) { const image = new Image(); image.decoding = "async"; image.src = url; }
}
const cell = (index) => (index % 3) * 50 + "% " + Math.floor(index / 3) * 50 + "%";
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Put Pip in `host`. Returns { setState, react, lookAt, state, destroy }.
 *   size        CSS size (number of pixels or any CSS length)
 *   state       starting state name
 *   interactive false makes Pip a still avatar that does not take clicks or focus
 */
export function mountPip(host, options = {}) {
  styles();
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), fine = matchMedia("(hover: hover) and (pointer: fine)");
  const root = document.createElement(options.interactive === false ? "span" : "button");
  root.className = "pip-sprite";
  if (options.size) root.style.setProperty("--pip-size", typeof options.size === "number" ? options.size + "px" : options.size);
  if (root.tagName === "BUTTON") { root.type = "button"; root.setAttribute("aria-label", "Pip, the Preflight mascot. Press to say hello."); }
  else root.setAttribute("aria-hidden", "true");
  root.innerHTML = '<span class="pip-float"><span class="pip-pose"><span class="pip-breathe"><span class="pip-body"><span class="pip-layer pip-directions"></span><span class="pip-layer pip-reactions"></span></span></span></span></span>';
  const body = root.querySelector(".pip-body"), directions = root.querySelector(".pip-directions"), reactions = root.querySelector(".pip-reactions");
  directions.style.backgroundImage = "url(" + SHEETS.directions + ")";
  reactions.style.backgroundImage = "url(" + SHEETS.reactions + ")";
  reactions.style.opacity = "0";
  host.append(root);

  let current = "idle", sector = -1, pointer = null, target = null, direction = "center", reaction = null;
  let timers = [], gazeTimer = 0, blinkTimer = 0, alive = true, boops = { count: 0, at: 0 };
  const later = (ms, fn) => { const id = setTimeout(() => { if (alive) fn(); }, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; clearTimeout(gazeTimer); };

  const face = (name) => { direction = name; directions.style.backgroundPosition = cell(DIRECTIONS.indexOf(name)); root.dataset.direction = name; };
  const show = (name) => {
    reaction = name;
    if (name) reactions.style.backgroundPosition = cell(REACTIONS.indexOf(name));
    reactions.style.opacity = name ? "1" : "0";
    directions.style.opacity = name ? "0" : "1";
    if (name) root.dataset.reaction = name; else delete root.dataset.reaction;
  };
  const move = (frames, duration = 460, repeat = 1) => { if (!reduce.matches) body.animate(frames, { duration, easing: "linear", iterations: repeat }); };

  const toward = (x, y) => {
    const box = root.getBoundingClientRect(), dx = x - (box.left + box.width / 2), dy = y - (box.top + box.height / 2);
    if (Math.hypot(dx, dy) < Math.max(DEAD_ZONE, box.width * 0.6)) { sector = -1; return "center"; }
    const angle = Math.atan2(dy, dx);
    // Hold the current sector until the point is well past its edge.
    if (sector !== -1 && Math.abs(wrap(angle - sector * SECTOR)) < SECTOR / 2 + HYSTERESIS) return CLOCKWISE[sector];
    sector = (Math.round(angle / SECTOR) + CLOCKWISE.length) % CLOCKWISE.length;
    return CLOCKWISE[sector];
  };
  const aim = () => {
    const spec = STATES[current];
    if (spec.gaze) return;
    if (target?.isConnected) { const box = target.getBoundingClientRect(); face(toward(box.left + box.width / 2, box.top + Math.min(box.height / 2, 160))); return; }
    if (spec.follow && pointer && fine.matches && !reduce.matches) { face(toward(pointer.x, pointer.y)); return; }
    face(spec.rest ?? "center");
  };
  const onPointer = (event) => { pointer = { x: event.clientX, y: event.clientY }; aim(); };
  if (fine.matches) { addEventListener("pointermove", onPointer, { passive: true }); addEventListener("scroll", aim, { passive: true, capture: true }); }

  const blink = () => {
    clearTimeout(blinkTimer);
    blinkTimer = setTimeout(() => {
      if (!alive) return;
      // Blink only from the front-facing pose, where the closed-eyes cell lines up with the open one.
      if (!reaction && direction === "center" && !reduce.matches && !document.hidden) { show("blink"); later(130, () => { if (reaction === "blink") show(null); }); }
      blink();
    }, 2600 + Math.random() * 3200);
  };
  blink();

  const cycle = (steps, index = 0) => {
    if (reduce.matches) { face(steps[0][0]); return; }
    face(steps[index][0]);
    gazeTimer = setTimeout(() => { if (alive && STATES[current].gaze === steps) cycle(steps, (index + 1) % steps.length); }, steps[index][1]);
  };

  function setState(name, opts = {}) {
    if (!STATES[name]) name = "idle";
    const again = name === current && !opts.force;
    const spec = STATES[name];
    if (again && !spec.enter) return;
    clearTimers();
    current = name;
    target = opts.target ?? null;
    root.dataset.state = name;
    root.dataset.pose = spec.pose ?? "";
    root.dataset.calm = String(Boolean(spec.calm));
    root.dataset.busy = String(Boolean(spec.gaze));
    sector = -1;
    show(null);
    if (spec.motion) move(spec.motion, spec.motion === HOP ? 620 : 480, spec.repeat ?? 1);
    if (spec.enter && !reduce.matches) {
      let at = 0;
      for (const [expression, ms] of spec.enter) { later(at, () => show(expression)); at += ms; }
      later(at, () => { show(null); if (spec.gaze) cycle(spec.gaze); else aim(); });
    } else if (spec.enter) {
      // Reduced motion: hold the most telling expression briefly, with no movement.
      show(spec.enter[spec.enter.length > 1 ? spec.enter.length - 1 : 0][0]);
      later(1400, () => { show(null); aim(); });
    }
    if (spec.gaze && !spec.enter) cycle(spec.gaze); else if (!spec.enter) aim();
  }
  /** A one-off expression that does not change the state. */
  function react(expression, ms = 800, frames = SQUASH) {
    if (!REACTIONS.includes(expression)) return;
    show(expression);
    move(frames, 420);
    later(ms, () => { if (reaction === expression) show(null); });
  }
  function lookAt(element) { target = element ?? null; aim(); }

  if (root.tagName === "BUTTON") root.addEventListener("click", () => {
    // The original "boop": a blink, then a small payoff; too many in a row and Pip gets dizzy.
    const now = Date.now();
    boops.count = now - boops.at < 1600 ? boops.count + 1 : 1;
    boops.at = now;
    if (boops.count >= 4) { boops.count = 0; react("dizzy", 1100); return; }
    show("blink");
    const payoff = ["heart", "sparkle", "delighted"][(boops.count - 1) % 3];
    later(120, () => show(payoff));
    later(680, () => { if (reaction === payoff) show(null); });
    move(SQUASH, 420);
  });

  face("center");
  setState(options.state ?? "idle", { force: true });
  return {
    element: root, setState, react, lookAt,
    get state() { return current; },
    get reaction() { return reaction; },
    get direction() { return direction; },
    destroy() { alive = false; clearTimers(); clearTimeout(blinkTimer); removeEventListener("pointermove", onPointer); removeEventListener("scroll", aim, { capture: true }); root.remove(); },
  };
}
