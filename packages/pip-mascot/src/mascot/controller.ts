import gsap from "gsap";
import { Color } from "three";
import {
  BASE_POSE,
  STATE_PALETTES,
  STATE_POSES,
  isPipState,
  type PipPose,
  type PipState,
} from "./states";

export type ReducedMotionMode = "auto" | "on" | "off";

export interface PipStateChange {
  /** The state the host application asked for. */
  state: PipState;
  /** What Pip is actually showing (differs only while hover makes an idle Pip curious). */
  display: PipState;
  previous: PipState;
}

type Listener = (change: PipStateChange) => void;

/** One-shot effect channels, driven by GSAP timelines on state entry. */
export interface PipFx {
  shakeX: number;
  spinY: number;
  headShake: number;
  hop: number;
  squash: number;
  flap: number;
  burst: number;
  ring: number;
}

const FX_ZERO: PipFx = { shakeX: 0, spinY: 0, headShake: 0, hop: 0, squash: 0, flap: 0, burst: 0, ring: 0 };

const POINTER_IDLE_MS = 4000;

/**
 * Framework-agnostic brain for Pip. It owns the current pose and animates it
 * with GSAP; the Three.js scene only reads from it each frame. This is the
 * object the host application talks to.
 */
export class PipController {
  readonly pose: PipPose = { ...BASE_POSE };
  readonly fx: PipFx = { ...FX_ZERO };
  readonly colors = {
    a: new Color(STATE_PALETTES.idle.a),
    b: new Color(STATE_PALETTES.idle.b),
    c: new Color(STATE_PALETTES.idle.c),
    accent: new Color(STATE_PALETTES.idle.accent),
  };

  /** Pointer position in −1…1 on both axes, relative to Pip. */
  readonly pointer = { x: 0, y: 0, lastMove: -Infinity };
  /** Set with lookAt() to point Pip's gaze somewhere specific. */
  gaze: { x: number; y: number } | null = null;
  trackPointer = true;

  private state: PipState = "idle";
  private display: PipState = "idle";
  private hover = false;
  private pokeHold: gsap.core.Tween | null = null;
  private poked = false;
  private timeline: gsap.core.Timeline | null = null;
  private listeners = new Set<Listener>();
  private motionMode: ReducedMotionMode = "auto";
  private systemReduced = false;

  constructor(initial: PipState = "idle") {
    this.state = initial;
    this.display = initial;
    Object.assign(this.pose, BASE_POSE, STATE_POSES[initial]);
    const palette = STATE_PALETTES[initial];
    this.colors.a.set(palette.a);
    this.colors.b.set(palette.b);
    this.colors.c.set(palette.c);
    this.colors.accent.set(palette.accent);
  }

  /** Subscribe to the OS reduced-motion setting. Returns a cleanup function. */
  attach(): () => void {
    if (typeof window === "undefined" || !window.matchMedia) return () => {};
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      this.systemReduced = query.matches;
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /** Move Pip to a state. Safe to call at any time, from any state. */
  setState(next: PipState, options: { immediate?: boolean } = {}): void {
    if (!isPipState(next)) {
      console.warn(`[Pip] Unknown state "${String(next)}" ignored.`);
      return;
    }
    const previous = this.state;
    this.state = next;
    this.refresh(previous, options.immediate ?? false, true);
  }

  getState(): PipState {
    return this.state;
  }

  getDisplayState(): PipState {
    return this.display;
  }

  /** Listen for state changes. Returns an unsubscribe function. */
  on(_event: "statechange", listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A small acknowledgement hop, e.g. when the user taps Pip. */
  poke(): void {
    if (!this.reduced) {
      gsap
        .timeline()
        .to(this.fx, { hop: 0.14, squash: 0.05, flap: 0.45, duration: 0.16, ease: "power2.out", overwrite: "auto" })
        .to(this.fx, { hop: 0, squash: 0, flap: 0, duration: 0.7, ease: "elastic.out(1, 0.45)" });
    }
    // On touch devices there is no hover, so a tap stands in for it briefly.
    this.poked = true;
    this.pokeHold?.kill();
    this.pokeHold = gsap.delayedCall(1.6, () => {
      this.poked = false;
      this.refresh(this.state, false, false);
    });
    this.refresh(this.state, false, false);
  }

  /** Point Pip's gaze at a spot (−1…1 on each axis), or pass null to release it. */
  lookAt(target: { x: number; y: number } | null): void {
    this.gaze = target ? { x: clamp(target.x), y: clamp(target.y) } : null;
  }

  setReducedMotion(mode: ReducedMotionMode): void {
    this.motionMode = mode;
    if (this.reduced) {
      this.timeline?.kill();
      gsap.killTweensOf(this.fx);
      Object.assign(this.fx, FX_ZERO);
    }
  }

  get reduced(): boolean {
    return this.motionMode === "on" || (this.motionMode === "auto" && this.systemReduced);
  }

  // ── Used by the renderer ─────────────────────────────────────────────────

  setHover(hover: boolean): void {
    if (this.hover === hover) return;
    this.hover = hover;
    this.refresh(this.state, false, false);
  }

  setTrackPointer(enabled: boolean): void {
    this.trackPointer = enabled;
  }

  setPointer(x: number, y: number): void {
    this.pointer.x = clamp(x);
    this.pointer.y = clamp(y);
    this.pointer.lastMove = performance.now();
  }

  releasePointer(): void {
    this.pointer.lastMove = -Infinity;
  }

  get pointerActive(): boolean {
    return this.trackPointer && performance.now() - this.pointer.lastMove < POINTER_IDLE_MS;
  }

  dispose(): void {
    this.timeline?.kill();
    this.pokeHold?.kill();
    gsap.killTweensOf(this.pose);
    gsap.killTweensOf(this.fx);
    Object.values(this.colors).forEach((color) => gsap.killTweensOf(color));
    this.listeners.clear();
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private refresh(previous: PipState, immediate: boolean, requested: boolean): void {
    const restful = this.state === "idle" || this.state === "tracking";
    const display: PipState = restful && (this.hover || this.poked) ? "curious" : this.state;
    const changed = display !== this.display;
    this.display = display;

    if (changed || immediate) this.animateTo(display, immediate);
    if (changed || requested) {
      const change: PipStateChange = { state: this.state, display, previous };
      this.listeners.forEach((listener) => listener(change));
    }
  }

  private animateTo(state: PipState, immediate: boolean): void {
    const target = { ...BASE_POSE, ...STATE_POSES[state] };
    const palette = STATE_PALETTES[state];
    const reduced = this.reduced;
    const duration = immediate ? 0 : reduced ? 0.25 : 0.85;
    const ease = reduced ? "power1.out" : "power3.out";

    gsap.to(this.pose, { ...target, duration, ease, overwrite: true });
    (["a", "b", "c", "accent"] as const).forEach((key) => {
      const to = new Color(palette[key]);
      gsap.to(this.colors[key], { r: to.r, g: to.g, b: to.b, duration, ease, overwrite: true });
    });

    this.timeline?.kill();
    gsap.killTweensOf(this.fx);
    if (reduced || immediate) {
      Object.assign(this.fx, FX_ZERO);
      return;
    }
    // Unwind any half-finished spin the short way round before the next effect.
    this.fx.spinY = wrapAngle(this.fx.spinY);
    this.fx.burst = 0;
    const timeline = gsap.timeline();
    timeline.to(this.fx, { ...FX_ZERO, duration: 0.18, ease: "power2.out" });
    ENTRANCES[state]?.(timeline, this.fx);
    this.timeline = timeline;
  }
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

function wrapAngle(angle: number): number {
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
}

/** One-shot flourishes played when a state is entered. */
const ENTRANCES: Partial<Record<PipState, (timeline: gsap.core.Timeline, fx: PipFx) => void>> = {
  tracking(tl, fx) {
    tl.to(fx, { hop: 0.06, duration: 0.18, ease: "power2.out" }).to(fx, {
      hop: 0,
      duration: 0.5,
      ease: "elastic.out(1, 0.5)",
    });
  },
  curious(tl, fx) {
    tl.to(fx, { hop: 0.1, flap: 0.35, duration: 0.2, ease: "power2.out" }).to(fx, {
      hop: 0,
      flap: 0,
      duration: 0.8,
      ease: "elastic.out(1, 0.4)",
    });
  },
  scanning(tl, fx) {
    tl.to(fx, { squash: -0.05, duration: 0.16, ease: "power2.out" }).to(fx, {
      squash: 0,
      duration: 0.6,
      ease: "elastic.out(1, 0.5)",
    });
  },
  contradiction(tl, fx) {
    tl.to(fx, { hop: 0.12, squash: 0.07, flap: 0.5, duration: 0.12, ease: "power3.out" })
      .to(fx, {
        keyframes: { shakeX: [0, 0.16, -0.14, 0.11, -0.08, 0.04, 0] },
        duration: 0.6,
        ease: "none",
      })
      .to(fx, { hop: 0, squash: 0, flap: 0, duration: 0.7, ease: "elastic.out(1, 0.4)" }, "<0.15");
  },
  inspecting(tl, fx) {
    tl.to(fx, { hop: -0.05, squash: -0.03, duration: 0.25, ease: "power2.out" }).to(fx, {
      hop: 0,
      squash: 0,
      duration: 0.6,
      ease: "power2.inOut",
    });
  },
  awaiting(tl, fx) {
    tl.fromTo(fx, { ring: 0.4 }, { ring: 0, duration: 0.9, ease: "power3.out" });
  },
  corrected(tl, fx) {
    tl.to(fx, { squash: -0.07, duration: 0.14, ease: "power2.in" })
      .to(fx, { spinY: Math.PI * 2, duration: 0.95, ease: "back.out(1.1)" })
      .to(fx, { hop: 0.2, squash: 0.06, flap: 0.6, duration: 0.3, ease: "power2.out" }, "<")
      .to(fx, { hop: 0, squash: 0, flap: 0, duration: 0.8, ease: "elastic.out(1, 0.45)" }, ">")
      .fromTo(fx, { burst: 0 }, { burst: 1, duration: 1.2, ease: "none" }, 0.45)
      .set(fx, { spinY: 0, burst: 0 });
  },
  verified(tl, fx) {
    tl.to(fx, { squash: -0.09, hop: -0.05, duration: 0.18, ease: "power2.in" })
      .to(fx, { hop: 0.32, squash: 0.08, flap: 0.3, duration: 0.3, ease: "power3.out" })
      .to(fx, { hop: 0, squash: 0, flap: 0, duration: 1, ease: "elastic.out(1, 0.4)" })
      .fromTo(fx, { burst: 0 }, { burst: 1, duration: 1.5, ease: "none" }, 0.4)
      .fromTo(fx, { ring: 0.5 }, { ring: 0, duration: 1.1, ease: "power3.out" }, 0.4)
      .set(fx, { burst: 0 });
  },
  insufficient(tl, fx) {
    tl.to(fx, {
      keyframes: { headShake: [0, 0.22, -0.2, 0.13, -0.08, 0] },
      duration: 1.5,
      ease: "sine.inOut",
    }).to(fx, { squash: -0.03, duration: 0.5, ease: "sine.out" }, "<").to(fx, {
      squash: 0,
      duration: 0.9,
      ease: "sine.inOut",
    });
  },
};
