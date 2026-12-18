import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Pip's silhouette is a sheet of paper inflated into a glass pillow:
 * a superellipse outline (rounded rectangle), a domed front and back, and the
 * top-right corner sliced off and folded forward. Everything here is
 * generated from these few numbers, so there are no model files to ship.
 */
export const BODY = {
  halfWidth: 0.82,
  halfHeight: 1.06,
  halfDepth: 0.44,
  /** Distance of the corner cut from the centre, along the 45° diagonal. */
  cut: 0.86,
  /** How far the folded corner reaches back in over the page. */
  foldReach: 0.4,
} as const;

const NX = Math.SQRT1_2;
const NY = Math.SQRT1_2;
// Unit vector along the cut line (down and to the right).
const TX = Math.SQRT1_2;
const TY = -Math.SQRT1_2;

function outline(x: number, y: number): number {
  return (x / BODY.halfWidth) ** 4 + (y / BODY.halfHeight) ** 4;
}

/** Height of the front surface above the z = 0 plane at (x, y). */
export function surfaceZ(x: number, y: number): number {
  const f = Math.sqrt(outline(x, y));
  return f >= 1 ? 0 : BODY.halfDepth * Math.sqrt(1 - f);
}

export function createBodyGeometry(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(2, 2, 2, 40, 52, 20);
  box.deleteAttribute("normal");
  box.deleteAttribute("uv");

  const position = box.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const softness = 0.035;

  for (let i = 0; i < position.count; i++) {
    // Push each cube vertex out along its direction onto the pillow surface.
    v.fromBufferAttribute(position, i).normalize();
    const t = 1 / Math.sqrt(Math.sqrt(outline(v.x, v.y)) + (v.z / BODY.halfDepth) ** 2);
    v.multiplyScalar(t);

    // Slice the corner: anything past the cut line is pulled back onto it.
    const over = v.x * NX + v.y * NY - BODY.cut;
    if (over > 0) {
      const keep = softness * (1 - Math.exp(-over / softness));
      v.x -= NX * (over - keep);
      v.y -= NY * (over - keep);
    }
    position.setXYZ(i, v.x, v.y, v.z);
  }

  const merged = mergeVertices(box, 1e-4);
  merged.computeVertexNormals();
  box.dispose();
  return merged;
}

/** Where along the cut line the page outline is crossed, on either side of its midpoint. */
function hingeExtent(direction: 1 | -1): number {
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const x = BODY.cut * NX + direction * mid * TX;
    const y = BODY.cut * NY + direction * mid * TY;
    if (outline(x, y) < 1) lo = mid;
    else hi = mid;
  }
  return lo * direction;
}

/** Position of the fold's hinge (midpoint of the cut line, on the front surface). */
export function hingePosition(): [number, number, number] {
  const x = BODY.cut * NX;
  const y = BODY.cut * NY;
  return [x, y, surfaceZ(x, y)];
}

/**
 * The folded corner: a triangle that hugs the front surface at rest and is
 * hinged along the cut line, so it can lift like an ear.
 *
 * Local space: +X runs along the hinge, −Y points in over the page.
 */
export function createFlapGeometry(): THREE.BufferGeometry {
  const inset = 0.88;
  const ax = hingeExtent(-1) * inset;
  const bx = hingeExtent(1) * inset;
  const tipX = (ax + bx) / 2;
  const tipY = -BODY.foldReach;
  const [hx, hy, hz] = hingePosition();

  const steps = 16;
  const positions: number[] = [];
  const indices: number[] = [];
  const indexAt: number[][] = [];

  for (let j = 0; j <= steps; j++) {
    indexAt[j] = [];
    for (let i = 0; i <= steps - j; i++) {
      const u = i / steps;
      const w = j / steps;
      const lx = ax + (bx - ax) * u + (tipX - ax) * w;
      const ly = tipY * w;
      const wx = hx + lx * TX + ly * NX;
      const wy = hy + lx * TY + ly * NY;
      indexAt[j][i] = positions.length / 3;
      positions.push(lx, ly, surfaceZ(wx, wy) + 0.016 - hz);
    }
  }
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps - j; i++) {
      const a = indexAt[j][i];
      const b = indexAt[j][i + 1];
      const c = indexAt[j + 1][i];
      indices.push(a, c, b);
      if (i < steps - j - 1) indices.push(b, c, indexAt[j + 1][i + 1]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export const MOUTH_SEGMENTS = 20;

/** A ribbon whose vertices are rewritten every frame to shape the mouth. */
export function createMouthGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const count = (MOUTH_SEGMENTS + 1) * 2;
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  const indices: number[] = [];
  for (let i = 0; i < MOUTH_SEGMENTS; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(indices);
  return geometry;
}

export function shapeMouth(geometry: THREE.BufferGeometry, smile: number, open: number, width: number): void {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const halfWidth = 0.035 + 0.1 * width;
  for (let i = 0; i <= MOUTH_SEGMENTS; i++) {
    const u = (i / MOUTH_SEGMENTS) * 2 - 1;
    const arch = 1 - u * u;
    const x = u * halfWidth;
    const centre = -smile * 0.062 * arch + smile * 0.02;
    const thickness = 0.03 * Math.sqrt(Math.max(1 - u ** 4, 0)) + open * 0.13 * arch;
    position.setXYZ(i * 2, x, centre + thickness * 0.3, 0);
    position.setXYZ(i * 2 + 1, x, centre - thickness * 0.7, 0);
  }
  position.needsUpdate = true;
}

/** Scatter directions for the celebration burst. */
export function createBurstGeometry(count: number): THREE.BufferGeometry {
  const directions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const lift = random() * 1.4 - 0.4;
    const radius = 0.75 + random() * 0.5;
    directions[i * 3] = Math.cos(angle) * radius;
    directions[i * 3 + 1] = lift;
    directions[i * 3 + 2] = Math.sin(angle) * radius * 0.6 + 0.3;
    seeds[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aDir", new THREE.Float32BufferAttribute(directions, 3));
  geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));
  return geometry;
}

/** Slow dust motes that give the dark stage some depth. */
export function createMoteGeometry(count: number): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let seed = 91;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (random() - 0.5) * 6.4;
    positions[i * 3 + 1] = (random() - 0.5) * 4.4;
    positions[i * 3 + 2] = -2.2 + random() * 2.6;
    seeds[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));
  return geometry;
}
