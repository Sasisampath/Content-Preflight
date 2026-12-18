import { createRoot } from "react-dom/client";
import { PipController } from "./controller";
import { PipMascot, type PipApi, type PipMascotProps } from "./PipMascot";
import type { PipState } from "./states";

export * from "./index";

export interface MountPipOptions
  extends Pick<PipMascotProps, "interactive" | "trackPointer" | "reducedMotion" | "eventBridge" | "onStateChange"> {
  state?: PipState;
}

export interface MountedPip extends PipApi {
  /** Remove Pip from the page and free its WebGL resources. */
  destroy(): void;
}

/**
 * Mount Pip into any element, from any framework (or none).
 * The element needs a size; Pip fills it.
 */
export function mountPip(element: HTMLElement, options: MountPipOptions = {}): MountedPip {
  const { state = "idle", ...props } = options;
  const controller = new PipController(state);
  const root = createRoot(element);
  root.render(<PipMascot controller={controller} {...props} />);

  return {
    setState: (next, opts) => controller.setState(next, opts),
    getState: () => controller.getState(),
    getDisplayState: () => controller.getDisplayState(),
    on: (event, listener) => controller.on(event, listener),
    poke: () => controller.poke(),
    lookAt: (target) => controller.lookAt(target),
    setReducedMotion: (mode) => controller.setReducedMotion(mode),
    destroy() {
      root.unmount();
      controller.dispose();
    },
  };
}
