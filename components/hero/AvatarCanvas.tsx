"use client";

import { useCallback, useEffect, useRef } from "react";
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { PaletteLut, type Bitmap } from "@/components/ascii/engine/image-modes";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import { loadSound } from "@/lib/sound/lazy";
import frames from "@/public/avatar/frames.json";
import {
  createAvatarScene,
  type AvatarFrames,
  type AvatarState,
} from "./avatar-scene";
import { PORTRAIT_LABEL, PORTRAIT_MIN_FONT_PX } from "./constants";

// Same aspect as the server-rendered portrait it replaces (242 × 149).
const COLS = 140;
const ROWS = 86;
const PALETTE: readonly string[] = frames.palette;

let loaded: AvatarFrames | null = null;
let loading: Promise<void> | null = null;

async function decode(url: string): Promise<Bitmap> {
  const blob = await (await fetch(url)).blob();
  const image = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(frames.width, frames.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, frames.width, frames.height);
  image.close();
  return ctx.getImageData(0, 0, frames.width, frames.height);
}

/** Fetches and decodes every frame once (≈160 KB of WebP). */
export function loadFrames(): Promise<void> {
  loading ??= Promise.all(
    frames.outfits.map((outfit) =>
      Promise.all(
        frames.angles.map((_, i) => decode(`/avatar/${outfit}-${i}.webp`)),
      ),
    ),
  ).then((bitmaps) => {
    loaded = {
      frames: bitmaps,
      lut: new PaletteLut(PALETTE, EXTRA_BASE),
      aspect: frames.width / frames.height,
    };
  });
  return loading;
}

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
    () => createAvatarScene(state.current, () => loaded),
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
        extraColors={PALETTE}
        placeholder=""
      />
    </div>
  );
}
