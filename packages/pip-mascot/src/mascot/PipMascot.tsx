import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from "react";
import { Canvas } from "@react-three/fiber";
import { PipController, type PipStateChange, type ReducedMotionMode } from "./controller";
import { PipScene } from "./PipScene";
import { STATE_INFO, isPipState, type PipState } from "./states";

/** What the host application can do with Pip. */
export type PipApi = Pick<
  PipController,
  "setState" | "getState" | "getDisplayState" | "on" | "poke" | "lookAt" | "setReducedMotion"
>;

export interface PipMascotProps {
  /** Declarative state. Change the prop and Pip transitions to it. */
  state?: PipState;
  /** Let Pip react to hover and taps. Turn off when Pip sits above clickable content. */
  interactive?: boolean;
  /** Follow the pointer anywhere on the page. */
  trackPointer?: boolean;
  /** "auto" follows the operating system's reduced-motion setting. */
  reducedMotion?: ReducedMotionMode;
  /** Also accept `pip:set-state` window events (see README). */
  eventBridge?: boolean;
  /** Bring your own controller if you need the API before the component mounts. */
  controller?: PipController;
  onStateChange?: (change: PipStateChange) => void;
  ref?: Ref<PipApi>;
  className?: string;
  style?: CSSProperties;
}

export function PipMascot({
  state,
  interactive = true,
  trackPointer = true,
  reducedMotion = "auto",
  eventBridge = false,
  controller: external,
  onStateChange,
  ref,
  className,
  style,
}: PipMascotProps) {
  const [own] = useState(() => external ?? new PipController(state));
  const controller = external ?? own;
  const wrapper = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState(true);
  const [caption, setCaption] = useState(() => STATE_INFO[controller.getDisplayState()].caption);

  useImperativeHandle(ref, () => controller, [controller]);

  useEffect(() => controller.attach(), [controller]);

  useEffect(() => {
    if (state && state !== controller.getState()) controller.setState(state);
  }, [controller, state]);

  useEffect(() => {
    controller.setReducedMotion(reducedMotion);
  }, [controller, reducedMotion]);

  useEffect(() => {
    controller.setTrackPointer(trackPointer);
  }, [controller, trackPointer]);

  const onChange = useRef(onStateChange);
  useEffect(() => {
    onChange.current = onStateChange;
  });
  useEffect(
    () =>
      controller.on("statechange", (change) => {
        setCaption(STATE_INFO[change.display].caption);
        onChange.current?.(change);
        if (eventBridge) window.dispatchEvent(new CustomEvent("pip:state-change", { detail: change }));
      }),
    [controller, eventBridge],
  );

  useEffect(() => {
    if (!eventBridge) return;
    const onSetState = (event: Event) => {
      const detail = (event as CustomEvent<{ state?: unknown }>).detail;
      if (isPipState(detail?.state)) controller.setState(detail.state);
    };
    window.addEventListener("pip:set-state", onSetState);
    return () => window.removeEventListener("pip:set-state", onSetState);
  }, [controller, eventBridge]);

  // Follow the pointer across the whole page, not just over the canvas.
  useEffect(() => {
    if (!trackPointer) return;
    const onMove = (event: PointerEvent) => {
      const rect = wrapper.current?.getBoundingClientRect();
      if (!rect) return;
      const x = (event.clientX - (rect.left + rect.width / 2)) / (window.innerWidth / 2);
      const y = -(event.clientY - (rect.top + rect.height / 2)) / (window.innerHeight / 2);
      controller.setPointer(x, y);
    };
    const onLeave = () => controller.releasePointer();
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [controller, trackPointer]);

  // Stop rendering while Pip is scrolled out of view.
  useEffect(() => {
    const element = wrapper.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={wrapper}
      className={className}
      role="img"
      aria-label={`Pip, the Content Preflight mascot. ${caption}`}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        touchAction: "pan-y",
        pointerEvents: interactive ? "auto" : "none",
        ...style,
      }}
    >
      <Canvas
        flat
        dpr={[1, 2]}
        frameloop={onScreen ? "always" : "never"}
        camera={{ position: [0, 0, 7.5], fov: 32 }}
        gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
        style={{ position: "absolute", inset: 0 }}
      >
        <PipScene controller={controller} />
      </Canvas>
    </div>
  );
}
