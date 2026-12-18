import * as THREE from "three";

const VARYING_VERTEX = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vP = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const UV_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The glass body. Not physically based (no transmission pass, which is costly
 * on phones): a vertical gradient, a Fresnel rim that is denser than the
 * centre, and two highlights are enough to read as a glass bubble.
 */
const BODY_FRAGMENT = /* glsl */ `
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uC;
  uniform vec3 uAccent;
  uniform float uGlow;
  uniform float uDesat;
  uniform float uOpacity;
  uniform float uScan;
  uniform float uScanY;
  uniform float uLines;
  uniform float uBack;
  uniform float uPaper;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;

  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(vV);

    float g = clamp(vP.y / 2.1 + 0.5 + vP.x * 0.22, 0.0, 1.0);
    vec3 base = mix(uA, uB, smoothstep(0.0, 0.55, g));
    base = mix(base, uC, smoothstep(0.45, 1.0, g));

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.2);
    vec3 L = normalize(vec3(-0.45, 0.8, 0.6));
    vec3 H = normalize(L + V);
    float diffuse = dot(N, L) * 0.5 + 0.5;
    float nh = max(dot(N, H), 0.0);
    float spec = pow(nh, 70.0);
    float sheen = pow(nh, 8.0) * 0.22;

    vec3 color = base * (0.34 + 0.72 * diffuse) + base * uGlow;
    color += vec3(spec * 0.9) + mix(base, vec3(1.0), 0.6) * sheen;
    color += mix(uC, vec3(1.0), 0.5) * fresnel * 0.8;

    float alpha = mix(0.42, 0.96, fresnel) + spec;

    float band = smoothstep(0.17, 0.0, abs(vP.y - uScanY)) * uScan;

    // Faint lines of "text" inside the lower half: Pip is a document.
    if (uBack < 0.5 && uPaper < 0.5 && vP.z > 0.0) {
      float rowPos = (vP.y + 0.92) / 0.15;
      float row = floor(rowPos);
      float inRows = step(0.0, rowPos) * step(rowPos, 3.0);
      float end = row < 0.5 ? 0.12 : (row < 1.5 ? 0.42 : 0.3);
      float bar = (1.0 - smoothstep(0.14, 0.24, abs(fract(rowPos) - 0.5)))
        * smoothstep(-0.47, -0.44, vP.x) * (1.0 - smoothstep(end - 0.03, end, vP.x)) * inRows;
      color += vec3(bar * uLines * (0.16 + band * 0.9));
      alpha += bar * uLines * 0.12;
    }

    color += mix(uAccent, vec3(1.0), 0.4) * band * 0.85;
    alpha += band * 0.3;

    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(color, vec3(luma), uDesat);

    if (uBack > 0.5) { color *= 0.5; alpha *= 0.55; }
    if (uPaper > 0.5) { color = mix(color, vec3(1.0), 0.36); alpha = max(alpha, 0.84); }

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0) * uOpacity);
    #include <colorspace_fragment>
  }
`;

export type BodyVariant = "front" | "back" | "flap";

export function createBodyMaterial(variant: BodyVariant): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VARYING_VERTEX,
    fragmentShader: BODY_FRAGMENT,
    uniforms: {
      uA: { value: new THREE.Color() },
      uB: { value: new THREE.Color() },
      uC: { value: new THREE.Color() },
      uAccent: { value: new THREE.Color() },
      uGlow: { value: 0 },
      uDesat: { value: 0 },
      uOpacity: { value: 1 },
      uScan: { value: 0 },
      uScanY: { value: 0 },
      uLines: { value: 0 },
      uBack: { value: variant === "back" ? 1 : 0 },
      uPaper: { value: variant === "flap" ? 1 : 0 },
    },
    transparent: true,
    side: variant === "back" ? THREE.BackSide : variant === "flap" ? THREE.DoubleSide : THREE.FrontSide,
    // The front shell writes depth so the face is hidden when Pip spins round.
    depthWrite: variant !== "back",
    toneMapped: false,
  });
}

/** Eyes are drawn as signed-distance shapes so lids, squints and smiles blend continuously. */
const EYE_FRAGMENT = /* glsl */ `
  uniform float uOpen;
  uniform float uSmile;
  uniform float uLid;
  uniform float uTilt;
  uniform float uOpacity;
  uniform vec2 uShine;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float open = max(uOpen, 0.07);

    float d = length(vec2(p.x / 0.78, p.y / (0.97 * open))) - 1.0;
    float aa = fwidth(d) * 1.2;
    float alpha = 1.0 - smoothstep(-aa, aa, d);

    // Happy crescent: bite a circle out of the bottom.
    float biteY = mix(-3.0, -0.42, uSmile);
    float bite = length(vec2(p.x / 0.95, p.y - biteY)) - 1.0;
    alpha *= smoothstep(-0.04, 0.04, bite);

    // Upper lid: a tilted straight edge that lowers over the eye.
    vec2 lidNormal = vec2(sin(uTilt), cos(uTilt));
    float lidHeight = mix(1.08, 0.1, uLid);
    alpha *= 1.0 - smoothstep(-0.04, 0.04, dot(p, lidNormal) - lidHeight);

    vec3 color = vec3(0.045, 0.04, 0.16) + vec3(0.08, 0.06, 0.22) * (p.y * 0.5 + 0.5);
    float shine = 1.0 - smoothstep(0.2, 0.26, length(p - vec2(0.26, 0.4) - uShine));
    float glint = 1.0 - smoothstep(0.07, 0.12, length(p - vec2(-0.3, -0.34) - uShine * 0.5));
    color = mix(color, vec3(1.0), max(shine, glint * 0.65) * (1.0 - uSmile));

    gl_FragColor = vec4(color, alpha * uOpacity);
    #include <colorspace_fragment>
  }
`;

export function createEyeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: UV_VERTEX,
    fragmentShader: EYE_FRAGMENT,
    uniforms: {
      uOpen: { value: 1 },
      uSmile: { value: 0 },
      uLid: { value: 0 },
      uTilt: { value: 0 },
      uOpacity: { value: 1 },
      uShine: { value: new THREE.Vector2() },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

const RADIAL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float alpha = pow(max(0.0, 1.0 - r), uPower) * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
    #include <colorspace_fragment>
  }
`;

/** A soft round falloff: used for blush, the back glow and the floor glow. */
export function createRadialMaterial(color: string, power: number, additive: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: UV_VERTEX,
    fragmentShader: RADIAL_FRAGMENT,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1 },
      uPower: { value: power },
    },
    transparent: true,
    depthWrite: false,
    depthTest: !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  });
}

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uDash;
  uniform float uArc;
  uniform float uSpin;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float line = 1.0 - smoothstep(0.011, 0.022, abs(r - 0.82));
    float halo = (1.0 - smoothstep(0.0, 0.13, abs(r - 0.82))) * 0.22;

    // Angle measured clockwise from the top, 0…1.
    float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
    float arc = max(1.0 - smoothstep(uArc - 0.006, uArc + 0.006, turn), step(0.999, uArc));
    float dash = mix(1.0, smoothstep(0.42, 0.5, abs(fract(turn * 30.0 + uSpin) - 0.5) * 2.0), uDash);

    gl_FragColor = vec4(uColor, (line * dash + halo * mix(1.0, 0.45, uDash)) * arc * uOpacity);
    #include <colorspace_fragment>
  }
`;

/** The halo ring: solid = complete, dashed = pending, partial arc = not enough. */
export function createRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: UV_VERTEX,
    fragmentShader: RING_FRAGMENT,
    uniforms: {
      uColor: { value: new THREE.Color() },
      uOpacity: { value: 0 },
      uDash: { value: 0 },
      uArc: { value: 1 },
      uSpin: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

const BURST_VERTEX = /* glsl */ `
  uniform float uBurst;
  uniform float uPixelScale;
  attribute vec3 aDir;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    float ease = 1.0 - pow(1.0 - uBurst, 3.0);
    vec3 p = aDir * (0.45 + (1.1 + aSeed) * ease);
    p.y -= uBurst * uBurst * 0.6 * aSeed;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = sin(3.14159 * clamp(uBurst, 0.0, 1.0)) * (0.5 + 0.5 * aSeed);
    gl_PointSize = uPixelScale * (70.0 + 110.0 * aSeed) * (1.0 - 0.4 * uBurst) / -mv.z;
  }
`;

const MOTE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelScale;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.22 + aSeed * 6.28) * 0.18;
    p.x += cos(uTime * 0.16 + aSeed * 9.0) * 0.12;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = 0.1 + 0.16 * (0.5 + 0.5 * sin(uTime * 0.7 + aSeed * 20.0));
    gl_PointSize = uPixelScale * (22.0 + 40.0 * aSeed) / -mv.z;
  }
`;

const SPARK_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float soft = max(0.0, 1.0 - length(q) * 2.0);
    float rays = max(0.0, 1.0 - abs(q.x) * abs(q.y) * 110.0) * soft;
    float alpha = (soft * soft * 0.55 + rays * 0.6) * vAlpha;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.45), alpha);
    #include <colorspace_fragment>
  }
`;

export function createSparkMaterial(kind: "burst" | "motes"): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: kind === "burst" ? BURST_VERTEX : MOTE_VERTEX,
    fragmentShader: SPARK_FRAGMENT,
    uniforms: {
      uColor: { value: new THREE.Color("#b9a4ff") },
      uBurst: { value: 0 },
      uTime: { value: 0 },
      uPixelScale: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

// ── Canvas-drawn textures for the status badges and the evidence sheet ──────

function canvasTexture(size: [number, number], draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size[0];
  canvas.height = size[1];
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export type GlyphKind = "check" | "bang" | "question";

export function createGlyphTexture(kind: GlyphKind): THREE.CanvasTexture {
  return canvasTexture([256, 256], (ctx) => {
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#fff";
    ctx.lineWidth = 30;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (kind === "check") {
      ctx.moveTo(58, 136);
      ctx.lineTo(108, 186);
      ctx.lineTo(200, 78);
      ctx.stroke();
    } else if (kind === "bang") {
      ctx.moveTo(128, 48);
      ctx.lineTo(128, 148);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(128, 206, 18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.arc(128, 92, 46, Math.PI * 1.05, Math.PI * 0.35, false);
      ctx.lineTo(128, 142);
      ctx.lineTo(128, 158);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(128, 210, 18, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** The small sheet Pip reads: a frosted card with lines of placeholder text. */
export function createDocTexture(): THREE.CanvasTexture {
  return canvasTexture([256, 336], (ctx) => {
    const w = 256;
    const h = 336;
    const r = 26;
    const fold = 58;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(w - fold, 0);
    ctx.lineTo(w, fold);
    ctx.lineTo(w, h - r);
    ctx.quadraticCurveTo(w, h, w - r, h);
    ctx.lineTo(r, h);
    ctx.quadraticCurveTo(0, h, 0, h - r);
    ctx.lineTo(0, r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.closePath();
    const paper = ctx.createLinearGradient(0, 0, w, h);
    paper.addColorStop(0, "rgba(255, 250, 240, 0.96)");
    paper.addColorStop(1, "rgba(232, 222, 255, 0.92)");
    ctx.fillStyle = paper;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w - fold, 0);
    ctx.lineTo(w - fold, fold - 14);
    ctx.quadraticCurveTo(w - fold, fold, w - fold + 14, fold);
    ctx.lineTo(w, fold);
    ctx.closePath();
    ctx.fillStyle = "rgba(190, 176, 235, 0.95)";
    ctx.fill();

    ctx.fillStyle = "rgba(70, 58, 120, 0.55)";
    const rows = [150, 176, 120, 168, 96];
    rows.forEach((length, index) => {
      const y = 86 + index * 46;
      ctx.beginPath();
      ctx.roundRect(36, y, length, 14, 7);
      ctx.fill();
    });
  });
}
