"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useLoadWhenVisible } from "@/lib/use-load-when-visible";
import type { DeckCard } from "./deck";

type Table = ComponentType<{ cards: DeckCard[] }>;

/** Swaps the plain list for the interactive deck once it is on screen. */
export function DeckIsland({
  cards,
  children,
}: {
  cards: DeckCard[];
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLoadWhenVisible(ref, 0.05);
  const [TableComponent, setTable] = useState<Table | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void import("./DeckTable").then((mod) => {
      if (!cancelled) setTable(() => mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  return (
    <div ref={ref} data-deck-ready={TableComponent ? "true" : "false"}>
      {TableComponent ? <TableComponent cards={cards} /> : children}
    </div>
  );
}
