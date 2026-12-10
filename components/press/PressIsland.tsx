"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useLoadWhenVisible } from "@/lib/use-load-when-visible";

/** Swaps the server-rendered resting stage for the live one once on screen. */
export function PressIsland({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLoadWhenVisible(ref, 0.05);
  const [Stage, setStage] = useState<ComponentType | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void import("./PressStage").then((mod) => {
      if (!cancelled) setStage(() => mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  return (
    <div ref={ref} data-press-ready={Stage ? "true" : "false"}>
      {Stage ? <Stage /> : children}
    </div>
  );
}
