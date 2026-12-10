"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { TRAIN_MIN_FONT_PX } from "./constants";
import {
  TRAIN_COLORS,
  TRAIN_GRID,
  TRAIN_LABEL,
  TRAIN_NARROW_MAX_PX,
  createTrainScene,
  type TrainScene,
} from "./train-scene";

const NARROW = `(max-width: ${TRAIN_NARROW_MAX_PX}px)`;

/** Writes the scene's live values into the HUD a few times a second. */
function useHud(scene: React.RefObject<TrainScene | null>) {
  useEffect(() => {
    const speed = document.querySelector("[data-train-speed]");
    const poles = document.querySelector("[data-train-poles]");
    const sway = document.querySelector("[data-train-sway]");
    const id = window.setInterval(() => {
      const s = scene.current;
      if (!s || document.hidden) return;
      const r = s.readout();
      if (speed) speed.textContent = String(r.speed);
      if (poles) poles.textContent = String(r.poles);
      if (sway) sway.textContent = r.sway.toFixed(1);
    }, 250);
    return () => window.clearInterval(id);
  }, [scene]);
}

/** The live train window (loaded lazily by TrainIsland). */
export default function TrainCanvas() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const scene = useRef<TrainScene | null>(null);
  useHud(scene);
  const factory = useCallback(() => {
    scene.current = createTrainScene();
    return scene.current;
  }, []);
  const { cols, rows } = narrow ? TRAIN_GRID.narrow : TRAIN_GRID.wide;

  return (
    <AsciiCanvas
      key={narrow ? "narrow" : "wide"}
      scene={factory}
      cols={cols}
      rows={rows}
      fps={30}
      minFontPx={TRAIN_MIN_FONT_PX}
      // A wide canvas: one device pixel per CSS pixel keeps it cheap.
      maxDpr={1}
      label={TRAIN_LABEL}
      className="train-art"
      extraColors={TRAIN_COLORS}
      localPalette
      // The window's CSS dusk gradient shows until the first frame.
      placeholder=""
    />
  );
}
