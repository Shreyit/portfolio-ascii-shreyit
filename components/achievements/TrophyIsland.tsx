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

/** Static trophy until it scrolls into view, then the turning one. */
export function TrophyIsland({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLoadWhenVisible(ref);
  const reduced = useReducedMotion();
  const [Live, setLive] = useState<ComponentType | null>(null);

  useEffect(() => {
    if (!visible || reduced) return;
    let cancelled = false;
    void import("./TrophyCanvas").then((m) => {
      if (!cancelled) setLive(() => m.default);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, reduced]);

  return (
    <div ref={ref} className="trophy-wrap" aria-hidden="true">
      {Live && !reduced ? <Live /> : children}
    </div>
  );
}
