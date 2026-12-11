// Shared helpers for the scenes gallery: palette building, deterministic
// randomness, noise, ordered dithering and a few easing functions. Pure —
// no DOM, no clocks — so scenes stay renderable on the server.
import { EXTRA_BASE } from "@/components/ascii/engine/palette";

export const clamp = (v: number, lo = 0, hi = 1) =>
  v < lo ? lo : v > hi ? hi : v;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, v: number) => {
  const t = clamp((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const fract = (v: number) => v - Math.floor(v);

/** Seeded PRNG (mulberry32): same seed, same sequence, on server and client. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash → 0..1. Stable per (x, y, seed). */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 2D value noise in 0..1. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Fractal Brownian motion over noise2, in roughly 0..1. */
export function fbm(x: number, y: number, octaves = 4, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += noise2(x, y, seed + o * 101) * amp;
    norm += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

/** 8×8 Bayer matrix, thresholds normalised to (0, 1). */
const BAYER8 = (() => {
  const m = [
    [0, 32, 8, 40, 2, 34, 10, 42],
    [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38],
    [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41],
    [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37],
    [63, 31, 55, 23, 61, 29, 53, 21],
  ];
  return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
})();

/** Ordered-dither threshold at a pixel; fixed to the grid, not the scene. */
export const bayer8 = (x: number, y: number) => BAYER8[(y & 7) * 8 + (x & 7)]!;

type Rgb = [number, number, number];

const parse = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb) =>
  "#" +
  c
    .map((v) =>
      Math.round(clamp(v, 0, 255))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

export function mixHex(a: string, b: string, t: number): string {
  const x = parse(a);
  const y = parse(b);
  return toHex([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]);
}

/**
 * Collects a scene's colours and hands out renderer palette indices.
 * `ramp` returns `n` indices running smoothly through the given stops, so
 * a brightness 0..1 can be mapped to a colour with `pick`.
 */
export class SceneColors {
  readonly colors: string[] = [];

  add(hex: string): number {
    const at = this.colors.indexOf(hex);
    if (at >= 0) return EXTRA_BASE + at;
    this.colors.push(hex);
    if (this.colors.length > 80) {
      throw new Error("SceneColors: more than 80 colours");
    }
    return EXTRA_BASE + this.colors.length - 1;
  }

  ramp(stops: readonly string[], n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const pos = (i / Math.max(1, n - 1)) * (stops.length - 1);
      const k = Math.min(stops.length - 2, Math.floor(pos));
      out.push(this.add(mixHex(stops[k]!, stops[k + 1]!, pos - k)));
    }
    return out;
  }
}

/** Index into a ramp by a 0..1 value. */
export const pick = (ramp: readonly number[], v: number) =>
  ramp[Math.min(ramp.length - 1, Math.max(0, Math.floor(v * ramp.length)))]!;

/** Character from a density ramp by a 0..1 value. */
export const glyph = (ramp: string, v: number) =>
  ramp.charCodeAt(
    Math.min(ramp.length - 1, Math.max(0, Math.floor(v * ramp.length))),
  );

/** Character codes used often enough to name. */
export const CH = {
  space: 32,
  full: 0x2588, // █
  upper: 0x2580, // ▀ (fg = top pixel, bg = bottom pixel)
  lower: 0x2584, // ▄
  light: 0x2591, // ░
  medium: 0x2592, // ▒
  dark: 0x2593, // ▓
} as const;

/** Row for a scene's corner readout: clear of the band's feathered edges
 *  and the caption chips along its lower edge. */
export const hudRow = (rows: number) => Math.round(rows * 0.72);

/**
 * Writes a small readout right-aligned to `cols - 3` on row `y`, keeping
 * each cell's background so the scene shows through behind the letters.
 * Call it last in a frame. Returns the column the text starts at.
 */
export function hud(
  grid: {
    cols: number;
    rows: number;
    bgs: Uint8Array;
    setCode(i: number, code: number, color?: number, bg?: number): void;
  },
  y: number,
  text: string,
  color: number,
): number {
  const { cols, rows } = grid;
  const x0 = cols - 3 - text.length;
  if (y < 0 || y >= rows) return x0;
  for (let k = 0; k < text.length; k += 1) {
    const x = x0 + k;
    if (x < 0 || x >= cols) continue;
    const i = y * cols + x;
    grid.setCode(i, text.charCodeAt(k), color, grid.bgs[i]!);
  }
  return x0;
}
