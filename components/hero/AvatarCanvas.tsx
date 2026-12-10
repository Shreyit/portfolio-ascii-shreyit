"use client";

import { useCallback, useEffect, useRef } from "react";
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { loadSound } from "@/lib/sound/lazy";
import { AVATAR_PALETTE, loadFrames, loadedFrames } from "./avatar-frames";
import { createAvatarScene, type AvatarState } from "./avatar-scene";
import { PORTRAIT_LABEL, PORTRAIT_MIN_FONT_PX } from "./constants";

// Same aspect as the server-rendered portrait it replaces (242 × 149).
const COLS = 140;
const ROWS = 86;

export { loadFrames };

/**
 * The avatar, live: turns toward the pointer, and steps through render
 * modes (blocks → braille → text → dots → binary) and outfits as its
 * section (.whoami) scrolls by; a click advances the mode.
 */
export default function AvatarCanvas() {
  const state = useRef<AvatarState>({ lookX: null, scroll: 0, clicks: 0 });

  useEffect(() => {
    void loadFrames();
    const section = document.querySelector<HTMLElement>(".whoami");
    let raf = 0;
    const publish = () => {
      raf = 0;
      if (!section) return;
      // 0 as the section's top passes 60% down the viewport, 1 once it has
      // scrolled most of the way up.
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      const s = (vh * 0.6 - rect.top) / (rect.height + vh * 0.4);
      state.current.scroll = Math.min(1, Math.max(0, s));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(publish);
    };
    const onMove = (e: PointerEvent) => {
      state.current.lookX = (e.clientX / window.innerWidth) * 2 - 1;
      schedule();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    publish();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", schedule);
    };
  }, []);

  const factory = useCallback(
    () => createAvatarScene(state.current, loadedFrames),
    [],
  );

  return (
    <div
      className="avatar-live"
      onPointerDown={() => {
        state.current.clicks += 1;
        void loadSound().then((s) => s.sfx("click"));
      }}
    >
      <AsciiCanvas
        scene={factory}
        cols={COLS}
        rows={ROWS}
        fps={30}
        minFontPx={PORTRAIT_MIN_FONT_PX}
        label={PORTRAIT_LABEL}
        className="portrait-art"
        transparent
        extraColors={AVATAR_PALETTE}
        placeholder=""
      />
    </div>
  );
}
