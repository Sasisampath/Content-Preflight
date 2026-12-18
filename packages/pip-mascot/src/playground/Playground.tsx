import { useEffect, useState } from "react";
import {
  PIP_STATES,
  PipController,
  PipMascot,
  STATE_INFO,
  type PipState,
  type ReducedMotionMode,
} from "../mascot";

/** A typical preflight run, used by "Play a preflight run". */
const DEMO_RUN: Array<[PipState, number]> = [
  ["idle", 1600],
  ["scanning", 3400],
  ["contradiction", 2800],
  ["inspecting", 3400],
  ["awaiting", 3000],
  ["corrected", 2800],
  ["verified", 3800],
  ["idle", 1200],
];

const MOTION_OPTIONS: Array<[ReducedMotionMode, string]> = [
  ["auto", "System"],
  ["off", "Full"],
  ["on", "Reduced"],
];

export function Playground() {
  const [pip] = useState(() => new PipController("idle"));
  const [state, setState] = useState<PipState>("idle");
  const [display, setDisplay] = useState<PipState>("idle");
  const [motion, setMotion] = useState<ReducedMotionMode>("auto");
  const [tracking, setTracking] = useState(true);
  const [demoStep, setDemoStep] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Handy for trying the API from the browser console: pip.setState("verified")
    (window as unknown as { pip: PipController }).pip = pip;
    return pip.on("statechange", (change) => {
      setState(change.state);
      setDisplay(change.display);
    });
  }, [pip]);

  // Number keys 1–9 and 0 jump straight to a state.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const index = "1234567890".indexOf(event.key);
      if (index < 0) return;
      setDemoStep(null);
      pip.setState(PIP_STATES[index]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pip]);

  useEffect(() => {
    if (demoStep === null) return;
    const [next, dwell] = DEMO_RUN[demoStep];
    pip.setState(next);
    const timer = window.setTimeout(
      () => setDemoStep(demoStep + 1 < DEMO_RUN.length ? demoStep + 1 : null),
      dwell,
    );
    return () => window.clearTimeout(timer);
  }, [demoStep, pip]);

  const choose = (next: PipState) => {
    setDemoStep(null);
    pip.setState(next);
  };

  const snippet = `pip.setState("${state}");`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const info = STATE_INFO[display];

  return (
    <main className="pg">
      <section className="stage" aria-label="Pip preview">
        <header className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span>Content Preflight</span>
          <span className="brand-sub">Mascot playground</span>
        </header>

        <PipMascot controller={pip} reducedMotion={motion} trackPointer={tracking} className="stage-canvas" />

        <div className="status" role="status" aria-live="polite">
          <span className="status-label">{info.label}</span>
          <span className="status-cue">{info.cue}</span>
        </div>
      </section>

      <aside className="panel" aria-label="Controls">
        <div className="panel-head">
          <h1>Pip</h1>
          <p>
            A small glass sheet of paper that inspects your content. Move the cursor, hover or tap Pip, then try
            every state below.
          </p>
        </div>

        <section>
          <h2 id="states-title">States</h2>
          <div className="states" role="group" aria-labelledby="states-title">
            {PIP_STATES.map((id, index) => (
              <button
                key={id}
                type="button"
                className="state"
                aria-pressed={state === id}
                onClick={() => choose(id)}
              >
                <kbd aria-hidden="true">{(index + 1) % 10}</kbd>
                <span>{STATE_INFO[id].label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="demo"
            aria-pressed={demoStep !== null}
            onClick={() => setDemoStep(demoStep === null ? 0 : null)}
          >
            {demoStep === null ? "▶ Play a preflight run" : "■ Stop the run"}
          </button>
        </section>

        <section>
          <h2 id="motion-title">Motion</h2>
          <div className="segmented" role="group" aria-labelledby="motion-title">
            {MOTION_OPTIONS.map(([mode, label]) => (
              <button key={mode} type="button" aria-pressed={motion === mode} onClick={() => setMotion(mode)}>
                {label}
              </button>
            ))}
          </div>
          <p className="note">
            “System” follows your device’s reduced-motion setting. Reduced keeps the expressions and cues but drops
            floating, spins, shakes and sparkles.
          </p>
          <label className="toggle">
            <input type="checkbox" checked={tracking} onChange={(event) => setTracking(event.target.checked)} />
            <span>Follow the cursor</span>
          </label>
        </section>

        <section>
          <h2>Trigger it from your app</h2>
          <div className="code">
            <code>{snippet}</code>
            <button type="button" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="note">
            <code>pip</code> is on <code>window</code> here, so you can run this in the console. See the README for
            the React component and the plain-JavaScript embed.
          </p>
        </section>
      </aside>
    </main>
  );
}
