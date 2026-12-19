/*
 * Pip on the landing page: mounts the existing Pip sprite (dist/js/pip/pip-sprite.js) into every [data-pip] host.
 * The animations illustrate how the product behaves; nothing here reads or sends data.
 *   data-pip="state"          the state Pip starts in
 *   data-pip-view="a [b]"     states Pip enters when its stage scrolls into view (a, then b after a moment)
 *   data-pip-button           Pip is a button (boop); otherwise a still avatar that takes no focus
 *   data-pip-target / -state  on a step or story: set that Pip's state while the element is mid-screen
 * Cursor following is Pip's own and runs only with a fine pointer and without reduced motion.
 */
import { mountPip } from "../js/pip/pip-sprite.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const byId = {};
const hosts = [...document.querySelectorAll("[data-pip]")];

for (const host of hosts) {
  const view = host.dataset.pipView;
  try {
    const pip = mountPip(host, { state: view ? "idle" : host.dataset.pip, interactive: host.hasAttribute("data-pip-button") });
    host.classList.add("is-live");
    host._pip = pip;
    if (host.id) byId[host.id] = pip;
  } catch (error) {
    console.error("[pip] could not mount", error);
  }
}
window.__pipCount = hosts.filter((host) => host._pip).length;

// Pip reacts when its stage comes into view.
const watched = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    watched.unobserve(entry.target);
    const host = entry.target._pipHost;
    const [first, second] = host.dataset.pipView.split(/\s+/);
    host._pip?.setState(first, { force: true });
    if (second) setTimeout(() => host._pip?.setState(second), reduce.matches ? 0 : 1500);
  }
}, { threshold: 0.5 });
for (const host of hosts) {
  if (!host.dataset.pipView || !host._pip) continue;
  const stage = host.closest(".pip-face, .footer__aperture, .shot") || host;
  stage._pipHost = host;
  watched.observe(stage);
}

// Steps and stories drive a travelling Pip (the process ring runner, the evidence frame).
const band = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) byId[entry.target.dataset.pipTarget]?.setState(entry.target.dataset.pipState);
  }
}, { rootMargin: "-45% 0px -45% 0px" });
document.querySelectorAll("[data-pip-target]").forEach((element) => band.observe(element));

// "One change. Everywhere.": Pip is surprised as the change appears, then concerned as it spreads.
const work = document.getElementById("work");
const workPip = byId["work-pip"];
if (work && workPip) {
  let shown = "", frame = 0;
  const update = () => {
    frame = 0;
    const box = work.getBoundingClientRect();
    if (box.top > innerHeight * 0.7 || box.bottom < 0) return;
    const progress = -box.top / Math.max(1, box.height - innerHeight);
    const want = reduce.matches || progress > 0.12 ? "concerned" : "surprised";
    if (want !== shown) { shown = want; workPip.setState(want); }
  };
  addEventListener("scroll", () => { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
  update();
}
