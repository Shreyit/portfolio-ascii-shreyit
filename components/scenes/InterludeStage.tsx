"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useLoadWhenVisible } from "@/lib/use-load-when-visible";
import { useReducedMotion } from "@/lib/motion/use-reduced-motion";
import type { InterludeLiveProps } from "./InterludeLive";
import type { SceneId } from "./loaders";

/**
 * Light shell around an interlude: shows the server frame and, once the
 * band nears the viewport (and motion is welcome), swaps in the live scene.
 * The canvas engine, the scene and the sound all load in that chunk.
 */
export function InterludeStage(props: {
  id: SceneId;
  caption: string;
  staticText: string;
  /** Display treatment from the scene (data-frame on the stage). */
  frame?: "crt";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // A viewport and a half ahead: the scene's code, its warm-up and its glyph
  // atlas are ready before it scrolls in, instead of costing frames mid-scroll.
  const near = useLoadWhenVisible(ref, 0, "150% 0px");
  const reduced = useReducedMotion();
  const [Live, setLive] = useState<ComponentType<InterludeLiveProps> | null>(
    null,
  );

  useEffect(() => {
    if (!near || reduced) return;
    let cancelled = false;
    // Off the scroll's critical frames: do the work when the browser is idle.
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(load, { timeout: 600 })
      : window.setTimeout(load, 50);
    function load() {
      void import("./InterludeLive").then((mod) => {
        if (!cancelled) setLive(() => mod.default);
      });
    }
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      window.clearTimeout(idle);
    };
  }, [near, reduced]);

  if (Live && !reduced) return <Live {...props} />;
  return (
    <div ref={ref} className="interlude-frame" data-frame={props.frame}>
      {props.children}
    </div>
  );
}
