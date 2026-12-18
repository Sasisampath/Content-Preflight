# Pip — the Content Preflight mascot

Pip is a small glass sheet of paper with a folded corner that inspects content. This folder is a
self-contained project: the character, a playground to test every state, and a small API for the
Content Preflight app to drive it.

Pip is generated in code (geometry, shaders, badge and sheet textures). There are no model, image
or font files, and no paid dependencies: Three.js, React Three Fiber, GSAP, React and Vite.

## Run the playground

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5183. Click a state, press `1`–`9` / `0`, or press **Play a preflight run**.
`pip` is on `window` there, so `pip.setState("verified")` works from the console.

## States

| State id        | Meaning               | What Pip does (besides colour)                         |
| --------------- | --------------------- | ------------------------------------------------------ |
| `idle`          | Idle and breathing    | Slow float, soft smile, blinks                         |
| `tracking`      | Cursor tracking       | Head and eyes follow the pointer closely               |
| `curious`       | Curious hover         | Head tilt, wide eyes, corner fold perks up             |
| `scanning`      | Document scanning     | Reads a sheet, scan beam sweeps Pip and the sheet      |
| `contradiction` | Contradiction detected| Recoil and shake, “!” badge, flagged line on the sheet |
| `inspecting`    | Inspecting evidence   | Leans in, one eye narrowed, magnifier over the sheet   |
| `awaiting`      | Awaiting approval     | Looks at the user, dashed rotating ring, “…” badge     |
| `corrected`     | Correction successful | Spin, tick badge, sparkles, big smile                  |
| `verified`      | All sources verified  | Hop, tick badge, full ring, happy crescent eyes        |
| `insufficient`  | Insufficient evidence | Droops and greys, “?” badge, incomplete ring, head shake|

Every status has a shape cue (badge, ring style, prop), so nothing depends on colour alone. Any
state can move to any other; a state is a set of numbers and transitions are tweens between them.

Hovering (or tapping, on touch screens) an `idle` or `tracking` Pip shows `curious` until the
pointer leaves. Your requested state is unchanged while that happens.

## Use it in the Content Preflight app

### Option A — React (recommended)

Copy `src/mascot/` into the app (for example `src/components/pip/`) and install the three runtime
packages:

```bash
npm install three @react-three/fiber gsap
```

```tsx
"use client"; // Next.js: Pip needs the browser

import { PipMascot, type PipState } from "@/components/pip";

export function PreflightStatus({ status }: { status: PipState }) {
  return (
    <div style={{ width: 280, height: 320 }}>
      <PipMascot state={status} />
    </div>
  );
}
```

Pip fills its parent, so give the parent a size. The canvas is transparent; put it on a dark surface.

For imperative control, pass a ref (React 19):

```tsx
const pip = useRef<PipApi>(null);

<PipMascot ref={pip} />;

pip.current?.setState("scanning");
```

Or create the controller yourself when the code that triggers states lives outside the component
tree:

```ts
import { PipController } from "@/components/pip";

export const pip = new PipController("idle");
// <PipMascot controller={pip} /> somewhere in the UI
// pip.setState("contradiction") anywhere else
```

In Next.js, load it without server rendering so Three.js stays out of the server bundle:

```tsx
const PipMascot = dynamic(() => import("@/components/pip").then((m) => m.PipMascot), { ssr: false });
```

### Option B — any page, no React needed

```bash
npm run build:lib
```

This writes `dist-lib/pip-mascot.js`, one ES module with everything bundled (about 380 kB gzipped).

```html
<div id="pip" style="width: 280px; height: 320px"></div>
<script type="module">
  import { mountPip } from "./pip-mascot.js";

  const pip = mountPip(document.getElementById("pip"), { state: "idle" });
  pip.setState("scanning");
  // pip.destroy() when the page section goes away
</script>
```

### Option C — window events

Pass `eventBridge` (prop, or `mountPip` option) and Pip listens for events, which is handy when the
caller cannot hold a reference:

```js
window.dispatchEvent(new CustomEvent("pip:set-state", { detail: { state: "verified" } }));
window.addEventListener("pip:state-change", (event) => console.log(event.detail.state));
```

## API

```ts
pip.setState(state, { immediate?: boolean }); // move to a state; immediate skips the transition
pip.getState();                               // the state you asked for
pip.getDisplayState();                        // what is shown (differs only during hover-curious)
pip.on("statechange", ({ state, display, previous }) => {}); // returns an unsubscribe function
pip.poke();                                   // small acknowledgement hop
pip.lookAt({ x, y });                         // aim the gaze, −1…1 per axis; lookAt(null) releases
pip.setReducedMotion("auto" | "on" | "off");
```

`PipMascot` props: `state`, `interactive` (hover and tap, default `true`; set `false` if Pip
overlaps clickable content), `trackPointer` (default `true`), `reducedMotion` (default `"auto"`),
`eventBridge`, `controller`, `onStateChange`, `ref`, `className`, `style`.

State names and labels are exported as `PIP_STATES` and `STATE_INFO`; `isPipState()` validates
untrusted input. Unknown states are ignored with a console warning.

### Suggested mapping from a preflight run

| App event                              | Call                              |
| -------------------------------------- | --------------------------------- |
| Document uploaded, check running       | `pip.setState("scanning")`        |
| Two sources disagree                   | `pip.setState("contradiction")`   |
| User opens a flagged claim             | `pip.setState("inspecting")`      |
| A suggested fix needs sign-off         | `pip.setState("awaiting")`        |
| Fix accepted and applied               | `pip.setState("corrected")`       |
| Every claim has a verified source      | `pip.setState("verified")`        |
| A claim has no usable source           | `pip.setState("insufficient")`    |
| Nothing in progress                    | `pip.setState("idle")`            |

## Accessibility, mobile and performance

- **Reduced motion.** With the OS setting on (or `reducedMotion="on"`), Pip keeps expressions,
  badges, ring and props, with short fades between states. Floating, breathing, head turns, spins,
  shakes, the scan sweep and sparkles are dropped; only the eyes follow the pointer.
- **Screen readers.** The canvas is exposed as an image whose label names the current state
  (“Pip, the Content Preflight mascot. Scanning the document.”). Pip is decoration for a status, not
  the status itself: keep the real status text in your UI.
- **Touch.** Tap replaces hover. With no pointer to follow, Pip looks around unprompted. Vertical
  page scrolling over the canvas still works.
- **Layout.** The scene scales to fit any canvas shape, portrait or landscape.
- **Cost.** About 8k vertices and two dozen draw calls, no post-processing, no shadows, pixel ratio
  capped at 2.
  Rendering pauses while Pip is scrolled off screen.

## Project layout

```
src/mascot/states.ts      state ids, labels, poses and palettes — edit here to tune expressions
src/mascot/controller.ts  PipController: the API, GSAP transitions and entrance flourishes
src/mascot/geometry.ts    procedural body, folded corner, mouth, particles
src/mascot/materials.ts   glass, eye, ring and particle shaders; badge and sheet textures
src/mascot/PipScene.tsx   the Three.js scene and per-frame rig
src/mascot/PipMascot.tsx  React component (canvas, pointer tracking, accessibility)
src/mascot/embed.tsx      mountPip() for non-React hosts
src/playground/           the test playground
```

To add a state: add its id to `PIP_STATES`, then a label in `STATE_INFO`, a pose in `STATE_POSES`
and a palette in `STATE_PALETTES`. TypeScript flags anything you miss. An entrance flourish in
`ENTRANCES` (controller.ts) is optional.

The site loads the built module from `dist/js/pip/pip-mascot.js`. After changing anything here, run `npm install && npm run build:lib` in this folder and copy `dist-lib/pip-mascot.js` there.
