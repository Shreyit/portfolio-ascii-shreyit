"use client";

import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import {
  TROPHY_COLOURS,
  TROPHY_COLS,
  TROPHY_ROWS,
  createTrophyScene,
} from "./trophy-scene";

export default function TrophyCanvas() {
  return (
    <AsciiCanvas
      scene={createTrophyScene}
      cols={TROPHY_COLS}
      rows={TROPHY_ROWS}
      fps={24}
      minFontPx={8}
      label="A gold trophy turning on its stand"
      className="trophy-art"
      transparent
      extraColors={TROPHY_COLOURS}
    />
  );
}
