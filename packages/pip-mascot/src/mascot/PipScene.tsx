import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { PipController } from "./controller";
import {
  createBodyGeometry,
  createBurstGeometry,
  createFlapGeometry,
  createMoteGeometry,
  createMouthGeometry,
  hingePosition,
  shapeMouth,
} from "./geometry";
import {
  createBodyMaterial,
  createDocTexture,
  createEyeMaterial,
  createGlyphTexture,
  createRadialMaterial,
  createRingMaterial,
  createSparkMaterial,
} from "./materials";

const damp = THREE.MathUtils.damp;
const DOC_POSITION: [number, number, number] = [1.0, -0.74, 0.66];
const WHITE = new THREE.Color("#ffffff");

function useResources() {
  const resources = useMemo(() => {
    const glyphMaterial = (kind: Parameters<typeof createGlyphTexture>[0]) =>
      new THREE.MeshBasicMaterial({
        map: createGlyphTexture(kind),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      });
    const flat = (color: string, opacity = 1, additive = false) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        toneMapped: false,
      });

    return {
      geometry: {
        body: createBodyGeometry(),
        flap: createFlapGeometry(),
        mouth: createMouthGeometry(),
        plane: new THREE.PlaneGeometry(1, 1),
        dot: new THREE.CircleGeometry(0.5, 24),
        lensRing: new THREE.TorusGeometry(0.17, 0.022, 12, 40),
        lensHandle: new THREE.CapsuleGeometry(0.024, 0.16, 4, 10),
        burst: createBurstGeometry(54),
        motes: createMoteGeometry(36),
      },
      material: {
        bodyBack: createBodyMaterial("back"),
        bodyFront: createBodyMaterial("front"),
        flap: createBodyMaterial("flap"),
        eyeL: createEyeMaterial(),
        eyeR: createEyeMaterial(),
        mouth: flat("#150f3a", 0.94),
        blush: createRadialMaterial("#ff6fa8", 1.4, false),
        backGlow: createRadialMaterial("#8a7dff", 2.2, true),
        floorGlow: createRadialMaterial("#8a7dff", 1.8, true),
        badgeGlow: createRadialMaterial("#8a7dff", 2, true),
        ring: createRingMaterial(),
        doc: new THREE.MeshBasicMaterial({
          map: createDocTexture(),
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
        mark: flat("#ff6f9c", 0),
        beam: flat("#38e8ff", 0, true),
        lens: flat("#ffffff", 0),
        lensGlass: flat("#c9a6ff", 0),
        check: glyphMaterial("check"),
        bang: glyphMaterial("bang"),
        question: glyphMaterial("question"),
        dots: flat("#ffffff", 0),
        burst: createSparkMaterial("burst"),
        motes: createSparkMaterial("motes"),
      },
    };
  }, []);

  useEffect(
    () => () => {
      Object.values(resources.geometry).forEach((geometry) => geometry.dispose());
      Object.values(resources.material).forEach((material) => {
        const map = (material as THREE.MeshBasicMaterial).map;
        map?.dispose();
        material.dispose();
      });
    },
    [resources],
  );

  return resources;
}

export function PipScene({ controller }: { controller: PipController }) {
  const { geometry, material } = useResources();
  const viewport = useThree((state) => state.viewport);
  const size = useThree((state) => state.size);
  const gl = useThree((state) => state.gl);
  const hinge = useMemo(() => hingePosition(), []);

  // Keep the whole composition (Pip, ring, sheet, badge) inside any canvas shape.
  const fit = Math.min(1, viewport.width / 3.5, viewport.height / 4.25);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const flap = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  const eyeL = useRef<THREE.Mesh>(null);
  const eyeR = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const floor = useRef<THREE.Mesh>(null);
  const doc = useRef<THREE.Group>(null);
  const beam = useRef<THREE.Mesh>(null);
  const lens = useRef<THREE.Group>(null);
  const badge = useRef<THREE.Group>(null);
  const check = useRef<THREE.Mesh>(null);
  const bang = useRef<THREE.Mesh>(null);
  const question = useRef<THREE.Mesh>(null);
  const dots = useRef<THREE.Group>(null);

  const live = useRef({ time: 0, lookX: 0, lookY: 0, headX: 0, headY: 0, blinkAt: 2, blink: 0 });

  // The frame loop mutates GPU resources, so it reaches them through a ref
  // rather than through the memoised values React treats as immutable.
  const stage = useRef({ geometry, material });

  useFrame((_, rawDelta) => {
    const { geometry, material } = stage.current;
    const delta = Math.min(rawDelta, 0.05);
    const s = live.current;
    const p = controller.pose;
    const fx = controller.fx;
    const colors = controller.colors;
    const reduced = controller.reduced;
    const motion = reduced ? 0 : 1;
    if (!reduced) s.time += delta;
    const t = s.time;

    // ── Gaze ──────────────────────────────────────────────────────────────
    let px = 0;
    let py = 0;
    if (controller.gaze) {
      px = controller.gaze.x;
      py = controller.gaze.y;
    } else if (controller.pointerActive) {
      px = controller.pointer.x;
      py = controller.pointer.y;
    } else if (!reduced) {
      // Nobody to follow (or a touch device): look around unprompted.
      px = Math.sin(t * 0.37) * 0.5 + Math.sin(t * 0.83 + 1.3) * 0.2;
      py = Math.sin(t * 0.29 + 2) * 0.25;
    }
    const scanY = reduced ? 0.15 : Math.sin(t * 1.9) * 0.85;
    const targetX = px * p.track + p.lookX + (Math.sin(t * 2.6) * 0.2 * p.scan + Math.cos(t * 1.3) * 0.1 * p.lens) * motion;
    const targetY = py * p.track + p.lookY + Math.sin(t * 1.7) * 0.1 * p.lens * motion;
    s.lookX = damp(s.lookX, targetX, 8, delta);
    s.lookY = damp(s.lookY, targetY, 8, delta);
    // Under reduced motion only the eyes follow; the head stays put.
    s.headX = damp(s.headX, px * p.headTrack * motion, 4.5, delta);
    s.headY = damp(s.headY, py * p.headTrack * motion, 4.5, delta);

    // ── Body ──────────────────────────────────────────────────────────────
    const bob = Math.sin(t * p.bobSpeed) * p.bob * motion;
    const sway = Math.sin(t * 0.6) * p.sway * motion;
    if (root.current) {
      root.current.position.set(
        fx.shakeX + Math.sin(t * 38) * p.jitter * motion,
        p.y + bob + fx.hop,
        0,
      );
      root.current.rotation.set(
        p.tiltX - s.headY * 0.4 - s.lookY * 0.06,
        s.headX * 0.55 + s.lookX * 0.1 + fx.spinY + fx.headShake + sway,
        p.tiltZ - s.headX * 0.07 + sway * 0.5,
      );
    }
    if (body.current) {
      const breath = Math.sin(t * 1.6) * p.breath * motion;
      const squash = p.squash + fx.squash;
      const wide = p.scale * (1 - squash * 0.6 - breath * 0.5);
      body.current.scale.set(wide, p.scale * (1 + squash + breath), wide);
    }
    if (flap.current) {
      const flutter = Math.sin(t * 2.1) * 0.03 * motion;
      flap.current.rotation.x = -Math.max(0, p.flap + fx.flap + flutter);
    }

    for (const shell of [material.bodyBack, material.bodyFront, material.flap]) {
      const u = shell.uniforms;
      u.uA.value.copy(colors.a);
      u.uB.value.copy(colors.b);
      u.uC.value.copy(colors.c);
      u.uAccent.value.copy(colors.accent);
      u.uGlow.value = p.glow;
      u.uDesat.value = p.desat;
      u.uOpacity.value = p.opacity;
      u.uScan.value = p.scan;
      u.uScanY.value = scanY;
      u.uLines.value = p.lines;
    }

    // ── Face ──────────────────────────────────────────────────────────────
    s.blinkAt -= delta;
    if (s.blinkAt <= 0) {
      s.blink = 1;
      s.blinkAt = 2.2 + Math.random() * 3.2;
    }
    s.blink = Math.max(0, s.blink - delta * 7);
    const lidClose = Math.sin(s.blink * Math.PI) * (1 - p.eyeSmile);
    const open = p.eyeOpen * (1 - lidClose * 0.94);

    if (face.current) face.current.position.set(s.lookX * 0.06, s.lookY * 0.045, 0);
    const eyes = [
      [eyeL.current, material.eyeL, p.lidL, 1],
      [eyeR.current, material.eyeR, p.lidR, -1],
    ] as const;
    for (const [mesh, eye, lid, side] of eyes) {
      const u = eye.uniforms;
      u.uOpen.value = open;
      u.uSmile.value = p.eyeSmile;
      u.uLid.value = lid;
      u.uTilt.value = p.lidTilt * side;
      u.uOpacity.value = p.opacity;
      (u.uShine.value as THREE.Vector2).set(-s.lookX * 0.09, -s.lookY * 0.09);
      mesh?.scale.setScalar(0.37 * p.eyeSize);
    }
    shapeMouth(geometry.mouth, p.mouthSmile, p.mouthOpen, p.mouthWidth);
    material.blush.uniforms.uOpacity.value = p.blush * 0.62 * p.opacity;

    // ── Stage light ───────────────────────────────────────────────────────
    const height = p.y + bob + fx.hop;
    material.backGlow.uniforms.uColor.value.copy(colors.b).lerp(colors.accent, 0.5);
    material.backGlow.uniforms.uOpacity.value = p.glowBack * 0.34 + p.glow * 0.25;
    material.floorGlow.uniforms.uColor.value.copy(colors.accent);
    material.floorGlow.uniforms.uOpacity.value = THREE.MathUtils.clamp(0.34 - height * 0.5, 0.08, 0.5) * (0.5 + p.glowBack);
    floor.current?.scale.set(2.5 * (1 - height * 0.5), 0.7 * (1 - height * 0.5), 1);

    const ringUniforms = material.ring.uniforms;
    ringUniforms.uColor.value.copy(colors.accent);
    ringUniforms.uOpacity.value = Math.min(1, p.ring + fx.ring);
    ringUniforms.uDash.value = p.ringDash;
    ringUniforms.uArc.value = p.ringArc;
    ringUniforms.uSpin.value = t * 0.35 * p.ringDash;
    ring.current?.scale.setScalar(3.25 * (1 + fx.ring * 0.6 + Math.sin(t * 2.2) * p.ringPulse * motion));

    material.motes.uniforms.uTime.value = t;
    material.motes.uniforms.uColor.value.copy(colors.accent);
    const pixelScale = (gl.getPixelRatio() * size.height) / 900;
    material.motes.uniforms.uPixelScale.value = pixelScale;
    material.burst.uniforms.uPixelScale.value = pixelScale;
    material.burst.uniforms.uBurst.value = fx.burst;
    material.burst.uniforms.uColor.value.copy(colors.accent);

    // ── Evidence sheet, scan beam, magnifier ──────────────────────────────
    if (doc.current) {
      doc.current.visible = p.doc > 0.01;
      doc.current.scale.setScalar(Math.max(p.doc, 0.001));
      doc.current.position.set(
        DOC_POSITION[0],
        DOC_POSITION[1] + Math.sin(t * 1.3 + 1) * 0.03 * motion - (1 - p.doc) * 0.25,
        DOC_POSITION[2],
      );
    }
    material.doc.opacity = Math.min(1, p.doc * 1.2);
    // The flagged line pulses slowly (about 1.4 Hz) while a contradiction is live.
    const pulse = p.bang > 0.5 && !reduced ? 0.6 + 0.4 * Math.sin(t * 9) : 1;
    material.mark.opacity = p.mark * 0.75 * pulse;
    material.mark.color.copy(colors.accent);
    material.beam.opacity = p.scan * 0.7;
    material.beam.color.copy(colors.accent);
    if (beam.current) beam.current.position.y = (scanY / 0.85) * 0.34;
    if (lens.current) {
      lens.current.visible = p.lens > 0.01;
      lens.current.scale.setScalar(Math.max(p.lens, 0.001));
      lens.current.position.set(
        -0.04 + Math.cos(t * 1.3) * 0.09 * motion,
        -0.02 + Math.sin(t * 1.7) * 0.1 * motion,
        0.16,
      );
    }
    material.lens.opacity = p.lens;
    material.lensGlass.opacity = p.lens * 0.22;
    material.lensGlass.color.copy(colors.accent);

    // ── Status badge ──────────────────────────────────────────────────────
    const badgeLevel = Math.max(p.check, p.bang, p.question, p.dots);
    if (badge.current) {
      badge.current.visible = badgeLevel > 0.01;
      badge.current.position.y = 1.32 + Math.sin(t * 1.5 + 0.6) * 0.035 * motion;
    }
    material.badgeGlow.uniforms.uColor.value.copy(colors.accent);
    material.badgeGlow.uniforms.uOpacity.value = badgeLevel * 0.5;
    const glyphs = [
      [check.current, material.check, p.check],
      [bang.current, material.bang, p.bang],
      [question.current, material.question, p.question],
    ] as const;
    for (const [mesh, glyph, level] of glyphs) {
      glyph.opacity = level;
      glyph.color.copy(colors.accent).lerp(WHITE, 0.55);
      mesh?.scale.setScalar(0.5 * (0.6 + 0.4 * level));
    }
    material.dots.opacity = p.dots;
    material.dots.color.copy(colors.accent).lerp(WHITE, 0.55);
    dots.current?.children.forEach((dot, index) => {
      const wave = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3.2 - index * 0.9);
      dot.scale.setScalar(0.085 + 0.05 * wave);
      dot.position.y = wave * 0.04 * motion;
    });
  });

  return (
    <group scale={fit}>
      <mesh geometry={geometry.plane} material={material.backGlow} position={[0, 0.1, -1.6]} scale={5.6} renderOrder={-4} />
      <mesh ref={ring} geometry={geometry.plane} material={material.ring} position={[0, 0, -0.7]} renderOrder={-3} />
      <mesh
        ref={floor}
        geometry={geometry.plane}
        material={material.floorGlow}
        position={[0, -1.78, 0]}
        rotation={[-1.25, 0, 0]}
        renderOrder={-3}
      />
      <points geometry={geometry.motes} material={material.motes} frustumCulled={false} renderOrder={-2} />

      <group ref={root}>
        <group ref={body}>
          <mesh geometry={geometry.body} material={material.bodyBack} renderOrder={1} />
          <mesh
            geometry={geometry.body}
            material={material.bodyFront}
            renderOrder={2}
            onPointerOver={() => controller.setHover(true)}
            onPointerOut={() => controller.setHover(false)}
            onClick={() => controller.poke()}
          />
          <group position={hinge} rotation={[0, 0, -Math.PI / 4]}>
            <group ref={flap}>
              <mesh geometry={geometry.flap} material={material.flap} renderOrder={3} />
            </group>
          </group>

          <group ref={face}>
            <mesh ref={eyeL} geometry={geometry.plane} material={material.eyeL} position={[-0.27, 0.15, 0.434]} rotation={[0, -0.2, 0]} renderOrder={4} />
            <mesh ref={eyeR} geometry={geometry.plane} material={material.eyeR} position={[0.27, 0.15, 0.434]} rotation={[0, 0.2, 0]} renderOrder={4} />
            <mesh geometry={geometry.mouth} material={material.mouth} position={[0, -0.15, 0.452]} frustumCulled={false} renderOrder={4} />
            <mesh geometry={geometry.plane} material={material.blush} position={[-0.52, -0.07, 0.365]} rotation={[0, -0.45, 0]} scale={[0.34, 0.24, 1]} renderOrder={4} />
            <mesh geometry={geometry.plane} material={material.blush} position={[0.52, -0.07, 0.365]} rotation={[0, 0.45, 0]} scale={[0.34, 0.24, 1]} renderOrder={4} />
          </group>
        </group>
      </group>

      <group ref={doc} position={DOC_POSITION} rotation={[-0.12, -0.35, -0.14]} visible={false}>
        <mesh geometry={geometry.plane} material={material.doc} scale={[0.6, 0.7875, 1]} renderOrder={5} />
        <mesh geometry={geometry.plane} material={material.mark} position={[-0.075, -0.04, 0.006]} scale={[0.32, 0.062, 1]} renderOrder={6} />
        <mesh ref={beam} geometry={geometry.plane} material={material.beam} position={[0, 0, 0.012]} scale={[0.7, 0.05, 1]} renderOrder={6} />
        <group ref={lens} visible={false}>
          <mesh geometry={geometry.dot} material={material.lensGlass} scale={0.34} renderOrder={7} />
          <mesh geometry={geometry.lensRing} material={material.lens} renderOrder={8} />
          <mesh geometry={geometry.lensHandle} material={material.lens} position={[0.2, -0.2, 0]} rotation={[0, 0, Math.PI / 4]} renderOrder={8} />
        </group>
      </group>

      <group ref={badge} position={[-1.14, 1.32, 0.3]} visible={false}>
        <mesh geometry={geometry.plane} material={material.badgeGlow} scale={1.1} renderOrder={8} />
        <mesh ref={check} geometry={geometry.plane} material={material.check} renderOrder={9} />
        <mesh ref={bang} geometry={geometry.plane} material={material.bang} renderOrder={9} />
        <mesh ref={question} geometry={geometry.plane} material={material.question} renderOrder={9} />
        <group ref={dots}>
          {[-0.17, 0, 0.17].map((x) => (
            <mesh key={x} geometry={geometry.dot} material={material.dots} position={[x, 0, 0]} renderOrder={9} />
          ))}
        </group>
      </group>

      <points geometry={geometry.burst} material={material.burst} frustumCulled={false} renderOrder={10} />
    </group>
  );
}
