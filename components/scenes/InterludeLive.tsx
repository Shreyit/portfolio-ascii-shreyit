"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { loadSound, loadedSound, whenSoundLoaded } from "@/lib/sound/lazy";
import { scrollMusicLevel } from "@/lib/sound/scroll-level";
import { SCENE_CLIENT, type SceneId } from "./loaders";
import { CELL_PX, INTERLUDE, MIN_COLS } from "./stage";
import { defaultParams, type SceneDef } from "./types";

export interface InterludeLiveProps {
  id: SceneId;
  caption: string;
  /** The server's static frame, shown until the live canvas is ready. */
  staticText: string;
  /** Display treatment from the scene ("crt"), set as data-frame. */
  frame?: "crt";
  /** Server-rendered figure: the no-JS and reduced-motion view. */
  children: ReactNode;
}

const colsFor = (width: number) =>
  Math.max(MIN_COLS, Math.min(INTERLUDE.cols, Math.round(width / CELL_PX)));

/** The running scene: its code, canvas and sound (loaded lazily). */
export default function InterludeLive({
  id,
  caption,
  staticText,
  frame,
  children,
}: InterludeLiveProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [def, setDef] = useState<SceneDef | null>(null);
  const [cols, setCols] = useState<number>(INTERLUDE.cols);
  const client = SCENE_CLIENT[id];

  useEffect(() => {
    let cancelled = false;
    void client.load().then((mod) => {
      if (!cancelled) setDef(mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  // Columns follow the band's width so cells stay roughly CELL_PX wide.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCols(colsFor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Music follows the band's scroll position, not intersection steps: loud
  // only while the band is near the viewport's centre, exactly 0 elsewhere.
  useEffect(() => {
    const el = ref.current;
    if (!el || !def || client.bed !== "music") return;
    let level = 0;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      level = scrollMusicLevel(rect.top, rect.height, window.innerHeight);
      loadedSound()?.music(level);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    measure();
    // The engine may load later (first gesture): apply the last level then.
    const cancel = whenSoundLoaded((sound) => sound.music(level));
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
      cancel();
      loadedSound()?.music(0);
    };
  }, [def, client]);

  // The scene's beat follows the music's audio clock when it plays.
  useEffect(() => {
    const clock = def?.clock;
    if (!clock) return;
    const cancel = whenSoundLoaded((sound) => {
      clock.beat = () => sound.beatPosition();
    });
    return () => {
      cancel();
      clock.beat = null;
    };
  }, [def]);

  // Ambient bed follows how much of the band is on screen.
  useEffect(() => {
    const el = ref.current;
    const bed = client.bed;
    if (!el || !def || bed === "music") return;
    // The engine may load later (first gesture): apply the last level then.
    let level = 0;
    const apply = () => whenSoundLoaded((sound) => sound.bed(bed, level));
    const observer = new IntersectionObserver(
      ([entry]) => {
        level = entry?.intersectionRatio ?? 0;
        apply();
      },
      { threshold: [0, 0.15, 0.3, 0.5, 0.7, 0.9, 1] },
    );
    observer.observe(el);
    const cancel = apply();
    return () => {
      observer.disconnect();
      cancel();
      level = 0;
      whenSoundLoaded((sound) => sound.bed(bed, 0))();
    };
  }, [def, client]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const pan = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    void loadSound().then((sound) => sound.sfx(client.press, { pan }));
  };

  const factory = useCallback(() => def!.create(defaultParams(def!)), [def]);

  return (
    <div
      ref={ref}
      className="interlude-frame"
      data-frame={frame}
      onPointerDown={onPointerDown}
    >
      {def ? (
        <AsciiCanvas
          key={cols}
          scene={factory}
          cols={cols}
          rows={INTERLUDE.rows}
          fps={def.fps ?? 30}
          minFontPx={4}
          // Full-bleed bands: 1 device pixel per CSS pixel keeps the fill
          // cost flat on retina screens; the pixel-art scenes stay crisp.
          maxDpr={1}
          label={caption}
          className="interlude-stage"
          extraColors={def.colors}
          localPalette
          placeholder={cols === INTERLUDE.cols ? staticText : ""}
        />
      ) : (
        children
      )}
    </div>
  );
}
