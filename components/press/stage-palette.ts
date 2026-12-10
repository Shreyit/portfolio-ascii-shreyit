// Colours for the canvas press stage. The renderer's palette index is a
// byte and the extra colours start at EXTRA_BASE, leaving 82 slots: the
// avatar photo gets a reduced copy of its own palette, the stage gets the
// site tones (at a few depths) and a handful of fixed props colours.
import { EXTRA_BASE } from "@/components/ascii/engine/palette";

/** Left → right crowd gradient (CSS custom properties) with fallbacks. */
export const TONE_VARS = [
  ["--tone-teal", "#5ee0c8"],
  ["--tone-sky", "#76aaff"],
  ["--tone-violet", "#b5a0ff"],
  ["--tone-rose", "#f381bd"],
  ["--tone-amber", "#ffbe5c"],
  ["--tone-coral", "#ff8a6b"],
] as const;
export const TONE_COUNT = TONE_VARS.length;

/** Brightness of each tone level (share mixed over the page background). */
export const TONE_LEVELS = [1, 0.66, 0.44, 0.28] as const;
export const LEVEL_COUNT = TONE_LEVELS.length;

/** Fixed stage colours, in palette order. */
export const STAGE_INKS = {
  white: "#ffffff",
  glow: "#fff1b8",
  skin: "#d9a07c",
  skinShade: "#9c6a50",
  hairDark: "#17120f",
  hairBrown: "#4a3022",
  woodTop: "#8a5a3c",
  deskFront: "#2a2026",
  deskShadow: "#17121a",
  plate: "#e9e1d3",
  micDark: "#2b2b31",
  micLight: "#8d8d99",
  onAir: "#ff3b3b",
} as const;
export type StageInk = keyof typeof STAGE_INKS;
const INK_KEYS = Object.keys(STAGE_INKS) as StageInk[];

/** Slots left for the avatar photo's palette. */
export const AVATAR_SLOTS = 82 - TONE_COUNT * LEVEL_COUNT - INK_KEYS.length;

/** First palette index of the tone block. */
export const TONE_BASE = EXTRA_BASE + AVATAR_SLOTS;
const INK_BASE = TONE_BASE + TONE_COUNT * LEVEL_COUNT;

/** Palette index of a tone (0..TONE_COUNT-1) at a level (0 = brightest). */
export function toneIndex(tone: number, level: number): number {
  const t = Math.min(TONE_COUNT - 1, Math.max(0, Math.round(tone)));
  const l = Math.min(LEVEL_COUNT - 1, Math.max(0, Math.round(level)));
  return TONE_BASE + t * LEVEL_COUNT + l;
}

/** Palette index of a fixed stage colour. */
export function ink(name: StageInk): number {
  return INK_BASE + INK_KEYS.indexOf(name);
}

type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: Rgb): string {
  return (
    "#" +
    [r, g, b]
      .map((v) =>
        Math.round(Math.min(255, Math.max(0, v)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Shrinks a palette to `size` colours by repeatedly merging the closest
 * pair (perceptually weighted), so a photo keeps its look in fewer slots.
 */
export function reducePalette(
  hexes: readonly string[],
  size: number,
): string[] {
  const clusters = hexes
    .map((h) => parseHex(h))
    .filter((c): c is Rgb => c !== null)
    .map((c) => ({ c, w: 1 }));
  const dist = (a: Rgb, b: Rgb) =>
    2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
  while (clusters.length > size) {
    let bi = 0;
    let bj = 1;
    let best = Infinity;
    for (let i = 0; i < clusters.length; i += 1) {
      for (let j = i + 1; j < clusters.length; j += 1) {
        // Weighted, so big clusters do not swallow everything near them.
        const a = clusters[i]!;
        const b = clusters[j]!;
        const d = (dist(a.c, b.c) * (a.w * b.w)) / (a.w + b.w);
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    }
    const a = clusters[bi]!;
    const b = clusters[bj]!;
    const w = a.w + b.w;
    a.c = mix(a.c, b.c, b.w / w);
    a.w = w;
    clusters.splice(bj, 1);
  }
  return clusters.map(({ c }) => toHex(c));
}

/**
 * The stage's extra colours, in renderer order: the avatar palette (reduced
 * to AVATAR_SLOTS, padded), then the tone levels, then the fixed inks.
 * `read` resolves a CSS custom property to #rrggbb (or null for fallback).
 */
export function stageColors(
  avatarPalette: readonly string[],
  read: (name: string) => string | null,
): { colors: string[]; avatar: string[] } {
  const avatar = reducePalette(avatarPalette, AVATAR_SLOTS);
  const padded = [...avatar];
  while (padded.length < AVATAR_SLOTS) padded.push(avatar[0] ?? "#000000");
  const bg = parseHex(read("--bg") ?? "") ?? [10, 10, 14];
  const tones: string[] = [];
  for (const [name, fallback] of TONE_VARS) {
    const tone = parseHex(read(name) ?? "") ?? parseHex(fallback)!;
    for (const level of TONE_LEVELS) tones.push(toHex(mix(bg, tone, level)));
  }
  return {
    colors: [...padded, ...tones, ...INK_KEYS.map((k) => STAGE_INKS[k])],
    avatar,
  };
}
