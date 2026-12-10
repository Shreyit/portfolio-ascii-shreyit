"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useLoadWhenVisible } from "@/lib/use-load-when-visible";
import styles from "./receipt.module.css";

const REDUCE = "(prefers-reduced-motion: reduce)";

/**
 * Wraps the server-rendered printer + receipt. The markup is complete without
 * JS (page already printed); once hydrated the paper is tucked back into the
 * printer, and the feed animation, sound and loupe load when the section is
 * actually on screen.
 */
export function ReceiptIsland({
  className,
  lines,
  children,
}: {
  className?: string;
  /** Number of lines on the miniature page: one platen step per line. */
  lines: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLoadWhenVisible(ref, 0.25);

  // Arm: hide the paper inside the printer until the feed runs.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const print = root.querySelector<HTMLButtonElement>("[data-print-receipt]");
    // Print just the receipt: a body-level copy that the print CSS keeps
    // while hiding every other top-level node (only while this runs).
    const onPrint = () => {
      const receipt = root.querySelector("[data-receipt]");
      if (!receipt) return;
      const sheet = document.createElement("div");
      sheet.className = styles.printSheet ?? "";
      sheet.appendChild(receipt.cloneNode(true));
      document.body.appendChild(sheet);
      const done = () => {
        sheet.remove();
        window.removeEventListener("afterprint", done);
      };
      window.addEventListener("afterprint", done);
      window.print();
    };
    if (print) {
      print.hidden = false;
      print.addEventListener("click", onPrint);
    }
    if (!window.matchMedia(REDUCE).matches && !root.dataset.print) {
      root.dataset.print = "armed";
    }
    return () => print?.removeEventListener("click", onPrint);
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!visible || !root) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    void import("./printer-motion").then((mod) => {
      if (!cancelled) stop = mod.runPrinter(root, lines);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [visible, lines]);

  return (
    <div ref={ref} className={className} data-receipt-stage>
      {children}
    </div>
  );
}
