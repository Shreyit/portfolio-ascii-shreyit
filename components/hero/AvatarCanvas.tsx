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
 * The hero avatar, live: turns toward the pointer, and steps through render
 * modes (blocks → braille → text → dots → binary) and outfits as the hero
 * scrolls away; a click advances the mode. Also publishes pointer and scroll
 * as CSS variables on .hero-top for the floating cards.
 */
export default function AvatarCanvas() {
  const state = useRef<AvatarState>({ lookX: null, scroll: 0, clicks: 0 });

  useEffect(() => {
    void loadFrames();
    const hero = document.querySelector<HTMLElement>(".hero-top");
    let raf = 0;
    const publish = () => {
      raf = 0;
      if (!hero) return;
      const rect = hero.getBoundingClientRect();
      const s = Math.min(1, Math.max(0, -rect.top / (rect.height * 0.9)));
      state.current.scroll = s;
      hero.style.setProperty("--hero-scroll", s.toFixed(3));
      hero.style.setProperty(
        "--hero-look",
        (state.current.lookX ?? 0).toFixed(3),
      );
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
