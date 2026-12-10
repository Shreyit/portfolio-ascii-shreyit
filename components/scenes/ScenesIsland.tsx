"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useLoadWhenVisible } from "@/lib/use-load-when-visible";

/** Loads the scenes gallery (and every scene's code) once it is on screen. */
export function ScenesIsland({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLoadWhenVisible(ref, 0.05);
  const [Lab, setLab] = useState<ComponentType | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void import("./ScenesLab").then((mod) => {
      if (!cancelled) setLab(() => mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  return (
    <div ref={ref} data-scenes-ready={Lab ? "true" : "false"}>
      {Lab ? <Lab /> : children}
    </div>
  );
}
