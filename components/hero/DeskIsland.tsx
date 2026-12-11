"use client";

import { useEffect } from "react";

/**
 * Wakes the desk's keyboard and mouse. The live part (key mapping, sound,
 * click-to-type) loads when the browser is idle after load, or at once on
 * the first key press or press on the desk; that first event is handed on
 * so it still shows. Renders nothing.
 */
export function DeskIsland() {
  useEffect(() => {
    const found = document.querySelector<HTMLElement>("[data-desk]");
    if (!found) return;
    const root: HTMLElement = found;
    let cancelled = false;
    let detach: (() => void) | null = null;
    let started = false;
    let idle = 0;
    let timer = 0;
    const pending: Event[] = [];

    const stopEarly = () => {
      window.removeEventListener("keydown", early, true);
      window.removeEventListener("keyup", early, true);
      root.removeEventListener("pointerdown", early);
    };
    function load() {
      if (started) return;
      started = true;
      void import("./desk-live").then(({ attachDesk }) => {
        if (cancelled) return;
        stopEarly();
        detach = attachDesk(root, pending.splice(0));
      });
    }
    function early(event: Event) {
      pending.push(event);
      load();
    }

    window.addEventListener("keydown", early, true);
    window.addEventListener("keyup", early, true);
    root.addEventListener("pointerdown", early);
    const schedule = () => {
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(load, { timeout: 3000 });
      } else {
        timer = window.setTimeout(load, 1500);
      }
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });

    return () => {
      cancelled = true;
      stopEarly();
      window.removeEventListener("load", schedule);
      if (idle) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
      detach?.();
    };
  }, []);
  return null;
}
