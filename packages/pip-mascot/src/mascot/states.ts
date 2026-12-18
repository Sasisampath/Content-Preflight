/**
 * Pip's state model.
 *
 * Every state is a "pose": a flat bag of numbers the renderer reads each frame.
 * Moving between states is just tweening one pose into another, which is what
 * makes every transition (any state → any state) smooth by construction.
 */

export const PIP_STATES = [
  "idle",
  "tracking",
  "curious",
  "scanning",
  "contradiction",
  "inspecting",
  "awaiting",
  "corrected",
  "verified",
  "insufficient",
] as const;

export type PipState = (typeof PIP_STATES)[number];

export function isPipState(value: unknown): value is PipState {
  return typeof value === "string" && (PIP_STATES as readonly string[]).includes(value);
}

export interface PipStateInfo {
  /** Short name for buttons and menus. */
  label: string;
  /** One-line, screen-reader friendly description of what Pip is doing. */
  caption: string;
  /** The non-colour cue Pip shows, so status never depends on colour alone. */
  cue: string;
}

export const STATE_INFO: Record<PipState, PipStateInfo> = {
  idle: {
    label: "Idle",
    caption: "Idle. Breathing and waiting for content.",
    cue: "Slow float, soft smile",
  },
  tracking: {
    label: "Cursor tracking",
    caption: "Following your cursor.",
    cue: "Head and eyes follow the pointer",
  },
  curious: {
    label: "Curious hover",
    caption: "Curious. Something caught Pip's eye.",
    cue: "Head tilt, corner fold perks up",
  },
  scanning: {
    label: "Document scanning",
    caption: "Scanning the document.",
    cue: "Scan beam, reading eyes",
  },
  contradiction: {
    label: "Contradiction detected",
    caption: "Contradiction detected.",
    cue: "Shake, “!” badge, flagged line",
  },
  inspecting: {
    label: "Inspecting evidence",
    caption: "Inspecting the evidence.",
    cue: "Magnifier, one eye narrowed",
  },
  awaiting: {
    label: "Awaiting approval",
    caption: "Awaiting your approval.",
    cue: "Dashed ring, “…” badge",
  },
  corrected: {
    label: "Correction successful",
    caption: "Correction applied.",
    cue: "Spin, tick badge, sparkles",
  },
  verified: {
    label: "All sources verified",
    caption: "All sources verified.",
    cue: "Tick badge, full ring, happy eyes",
  },
  insufficient: {
    label: "Insufficient evidence",
    caption: "Insufficient evidence.",
    cue: "Droop, “?” badge, incomplete ring",
  },
};

export interface PipPose {
  // Body
  y: number;
  tiltX: number;
  tiltZ: number;
  scale: number;
  squash: number;
  glow: number;
  desat: number;
  opacity: number;
  glowBack: number;
  // Continuous motion (amplitudes; all zeroed under reduced motion)
  bob: number;
  bobSpeed: number;
  breath: number;
  sway: number;
  jitter: number;
  // Gaze
  track: number;
  headTrack: number;
  lookX: number;
  lookY: number;
  // Face
  eyeOpen: number;
  eyeSmile: number;
  eyeSize: number;
  lidL: number;
  lidR: number;
  lidTilt: number;
  mouthSmile: number;
  mouthOpen: number;
  mouthWidth: number;
  blush: number;
  // Folded corner (Pip's "ear")
  flap: number;
  // Props and cues
  lines: number;
  scan: number;
  doc: number;
  mark: number;
  lens: number;
  ring: number;
  ringDash: number;
  ringArc: number;
  ringPulse: number;
  check: number;
  bang: number;
  question: number;
  dots: number;
}

export const BASE_POSE: PipPose = {
  y: 0,
  tiltX: 0,
  tiltZ: 0,
  scale: 1,
  squash: 0,
  glow: 0.12,
  desat: 0,
  opacity: 1,
  glowBack: 0.5,
  bob: 0.07,
  bobSpeed: 1.1,
  breath: 0.022,
  sway: 0.03,
  jitter: 0,
  track: 0.55,
  headTrack: 0.4,
  lookX: 0,
  lookY: 0,
  eyeOpen: 1,
  eyeSmile: 0,
  eyeSize: 1,
  lidL: 0,
  lidR: 0,
  lidTilt: 0,
  mouthSmile: 0.55,
  mouthOpen: 0.25,
  mouthWidth: 1,
  blush: 0.55,
  flap: 0.1,
  lines: 0.5,
  scan: 0,
  doc: 0,
  mark: 0,
  lens: 0,
  ring: 0,
  ringDash: 0,
  ringArc: 1,
  ringPulse: 0,
  check: 0,
  bang: 0,
  question: 0,
  dots: 0,
};

/** Per-state overrides on top of BASE_POSE. */
export const STATE_POSES: Record<PipState, Partial<PipPose>> = {
  idle: {},
  tracking: {
    track: 1,
    headTrack: 1,
    eyeSize: 1.06,
    mouthOpen: 0.1,
    mouthSmile: 0.6,
    flap: 0.25,
    bob: 0.05,
  },
  curious: {
    track: 1,
    headTrack: 0.9,
    y: 0.05,
    tiltZ: -0.16,
    scale: 1.05,
    glow: 0.22,
    eyeSize: 1.16,
    mouthOpen: 0.6,
    mouthWidth: 0.5,
    mouthSmile: 0.3,
    blush: 0.8,
    flap: 0.62,
  },
  scanning: {
    track: 0.1,
    headTrack: 0.15,
    lookX: 0.42,
    lookY: -0.5,
    tiltX: 0.1,
    tiltZ: -0.05,
    glow: 0.2,
    eyeOpen: 0.85,
    lidL: 0.22,
    lidR: 0.22,
    mouthSmile: 0.1,
    mouthOpen: 0,
    mouthWidth: 0.6,
    blush: 0.3,
    flap: 0.2,
    bob: 0.04,
    lines: 1,
    scan: 1,
    doc: 1,
  },
  contradiction: {
    track: 0.15,
    headTrack: 0.15,
    lookX: 0.4,
    lookY: -0.45,
    y: 0.08,
    tiltZ: 0.07,
    glow: 0.3,
    eyeSize: 1.2,
    mouthSmile: -0.2,
    mouthOpen: 0.85,
    mouthWidth: 0.38,
    blush: 0.2,
    flap: 0.85,
    bob: 0.03,
    jitter: 0.006,
    lines: 0.8,
    doc: 1,
    mark: 1,
    bang: 1,
  },
  inspecting: {
    track: 0.1,
    headTrack: 0.2,
    lookX: 0.45,
    lookY: -0.5,
    tiltX: 0.14,
    tiltZ: -0.1,
    scale: 1.04,
    eyeSize: 1.05,
    lidR: 0.45,
    lidTilt: 0.3,
    mouthSmile: 0,
    mouthOpen: 0,
    mouthWidth: 0.5,
    blush: 0.35,
    flap: 0.3,
    bob: 0.035,
    lines: 0.8,
    doc: 1,
    mark: 1,
    lens: 1,
  },
  awaiting: {
    track: 0.35,
    headTrack: 0.3,
    lookY: 0.08,
    tiltZ: 0.1,
    eyeSize: 1.08,
    mouthSmile: 0.35,
    mouthOpen: 0,
    mouthWidth: 0.7,
    blush: 0.6,
    flap: 0.3,
    bob: 0.05,
    bobSpeed: 0.8,
    ring: 0.8,
    ringDash: 1,
    ringPulse: 0.035,
    dots: 1,
  },
  corrected: {
    track: 0.5,
    glow: 0.3,
    eyeSize: 1.05,
    mouthSmile: 0.9,
    mouthOpen: 0.5,
    blush: 0.8,
    flap: 0.3,
    lines: 0.9,
    check: 1,
  },
  verified: {
    track: 0.3,
    y: 0.08,
    glow: 0.38,
    eyeSmile: 1,
    mouthSmile: 1,
    mouthOpen: 0.8,
    blush: 1,
    flap: 0.45,
    bob: 0.09,
    lines: 1,
    ring: 1,
    ringPulse: 0.03,
    check: 1,
  },
  insufficient: {
    track: 0.2,
    headTrack: 0.2,
    lookX: -0.25,
    lookY: -0.35,
    y: -0.1,
    tiltX: 0.08,
    tiltZ: -0.09,
    squash: -0.04,
    glow: 0.02,
    desat: 0.5,
    opacity: 0.88,
    glowBack: 0.25,
    eyeOpen: 0.85,
    lidL: 0.38,
    lidR: 0.38,
    lidTilt: -0.38,
    mouthSmile: -0.55,
    mouthOpen: 0,
    mouthWidth: 0.6,
    blush: 0.12,
    flap: 0.02,
    bob: 0.03,
    bobSpeed: 0.7,
    breath: 0.03,
    lines: 0.12,
    ring: 0.45,
    ringArc: 0.58,
    question: 1,
  },
};

export interface PipPalette {
  /** Bottom of the body gradient. */
  a: string;
  /** Middle. */
  b: string;
  /** Top. */
  c: string;
  /** Glow, ring, badge and scan colour. */
  accent: string;
}

const DEFAULT_PALETTE: PipPalette = { a: "#4fd8ff", b: "#8a7dff", c: "#ff9ad5", accent: "#b9a4ff" };

export const STATE_PALETTES: Record<PipState, PipPalette> = {
  idle: DEFAULT_PALETTE,
  tracking: DEFAULT_PALETTE,
  curious: { a: "#5ee0ff", b: "#9a84ff", c: "#ffa3dc", accent: "#ff9ad5" },
  scanning: { a: "#38e8ff", b: "#6f8dff", c: "#c58bff", accent: "#38e8ff" },
  contradiction: { a: "#ff5f8f", b: "#c04dff", c: "#ffb199", accent: "#ff6f9c" },
  inspecting: { a: "#5ecbff", b: "#9d7bff", c: "#ff8fd0", accent: "#c9a6ff" },
  awaiting: { a: "#8f7bff", b: "#b68cff", c: "#ffc79a", accent: "#ffc79a" },
  corrected: { a: "#5ee7ff", b: "#7f9bff", c: "#ff9ad5", accent: "#7df0ff" },
  verified: { a: "#5effd0", b: "#5ecbff", c: "#b59bff", accent: "#6ff5d6" },
  insufficient: { a: "#6f86a8", b: "#7d78b8", c: "#a98fb5", accent: "#9aa3c7" },
};
