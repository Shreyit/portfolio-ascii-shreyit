// Train window at dusk: the hero. A view from a moving carriage, drawn as
// square LED-like pixels (two per cell via ▀) quantised to a small palette
// with an 8×8 ordered dither. Far to near: a lavender-to-ember sky with a
// low sun, a band of clouds lit from it, hazy hills, a lake that mirrors
// the sky, a tree line, fields that stream past faster the nearer they are,
// and telegraph poles with sagging wires. The name sits on the glass, still
// while the scenery sways and scrolls behind it.
//
// Pure — no DOM, no clocks — so `staticFrame` runs on the server.
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { AsciiScene, PointerInput } from "@/components/ascii/engine/scene";
import {
  CH,
  SceneColors,
  bayer8,
  clamp,
  fbm,
  hash2,
  lerp,
  noise2,
  smoothstep,
} from "@/components/scenes/kit";

/** Grid sizes: one for wide screens, one for phones (breakpoint in px). */
export const TRAIN_GRID = {
  wide: { cols: 192, rows: 46 },
  narrow: { cols: 96, rows: 46 },
} as const;
export const TRAIN_NARROW_MAX_PX = 640;

export const TRAIN_NAME = "SHREYIT SINHA";
export const TRAIN_LABEL =
  "Shreyit Sinha, written on the glass of a train window at dusk: a low sun over a lake, clouds lit orange and pink, trees and telegraph poles streaming past. Move the pointer to lean and look along the line.";

// --- Palette ---------------------------------------------------------------

const palette = new SceneColors();
const RAMPS: readonly (readonly [readonly string[], number])[] = [
  // Sky, top: lavender (left) to deep blue (right).
  [["#c9b6ee", "#a596e0", "#7c74cc", "#5452a8", "#363a83", "#232862"], 11],
  // Sky, middle: mauve violet.
  [["#c89fd6", "#a283c6", "#7a66aa"], 5],
  // Warm horizon band and sun: pink, salmon, peach, gold, cream.
  [["#e48fb0", "#f39d8c", "#ffb27c", "#ffcd8c", "#ffe6b4", "#fff7e6"], 13],
  // Embers near the sun's foot.
  [["#b8424a", "#df5c48", "#ff8452"], 4],
  // Cloud bodies in shade.
  [["#463a6c", "#65548a", "#8c6fa2", "#b97f9f"], 6],
  // Land: near-black plum up to hazy far-hill violet.
  [
    [
      "#0a070f",
      "#130d1a",
      "#1d1527",
      "#2a1f37",
      "#3a2c4d",
      "#4f3e68",
      "#6a5788",
      "#8a75a6",
    ],
    14,
  ],
  // Warm darks: lit field rows, rim light on the trees.
  [["#2c1a25", "#48282e", "#773c37", "#b45d3f", "#ee8a4e"], 7],
  // Lake: the mirrored sky, darker.
  [["#2f2a58", "#4c4178", "#7a6090", "#a8788f"], 5],
];
for (const [stops, n] of RAMPS) palette.ramp(stops, n);
/** Palette (hex), appended at EXTRA_BASE by the renderer. */
export const TRAIN_COLORS: readonly string[] = palette.colors;

type Rgb = [number, number, number];
const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const PAL: Rgb[] = TRAIN_COLORS.map(hex);
const PAL_BASE = EXTRA_BASE;

/** Index (into TRAIN_COLORS) of the palette colour nearest an RGB triple. */
export function nearestColor(r: number, g: number, b: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < PAL.length; i += 1) {
    const p = PAL[i]!;
    const dr = p[0] - r;
    const dg = p[1] - g;
    const db = p[2] - b;
    // Weighted: the eye is most sensitive to green, least to blue.
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// 5 bits per channel → nearest palette entry, built once.
const LUT_BITS = 5;
const LUT_N = 1 << LUT_BITS;
let lut: Uint8Array | null = null;
function getLut(): Uint8Array {
  if (lut) return lut;
  lut = new Uint8Array(LUT_N * LUT_N * LUT_N);
  const step = 256 / LUT_N;
  for (let r = 0; r < LUT_N; r += 1) {
    for (let g = 0; g < LUT_N; g += 1) {
      for (let b = 0; b < LUT_N; b += 1) {
        lut[(r * LUT_N + g) * LUT_N + b] = nearestColor(
          (r + 0.5) * step,
          (g + 0.5) * step,
          (b + 0.5) * step,
        );
      }
    }
  }
  return lut;
}
const DITHER = 26; // ordered-dither amplitude, in 0..255 channel units

// --- Pure helpers (unit-tested) ---------------------------------------------

/** Train speed in km/h at time t (s): wanders between 93 and 99. */
export function speedAt(t: number): number {
  const v = 96 + 2.1 * Math.sin(t * 0.13) + 0.9 * Math.sin(t * 0.41 + 1.3);
  return clamp(v, 93, 99);
}

const KICK_S = 2.7; // a rail joint every so often

/**
 * Sideways sway at time t (s): each rail joint kicks the carriage, which
 * rings down as a damped sine, over a slow roll. Roughly −4..4.
 */
export function swayAt(t: number): number {
  const k = Math.floor(t / KICK_S);
  const p = t - k * KICK_S;
  const amp = (hash2(k, 7, 31) * 2 - 1) * 3.2;
  const ring = amp * Math.exp(-1.5 * p) * Math.sin(Math.PI * 2 * 1.1 * p);
  return ring + 0.8 * Math.sin(t * 0.7);
}

/** Whole pixels the view shifts for a sway value (−1, 0 or 1). */
export const swayPixels = (sway: number) =>
  Math.max(-1, Math.min(1, Math.round(sway / 2.4)));

/** Wire height between two poles: a parabolic sag, deepest midway. */
export function wireY(y0: number, sag: number, s: number): number {
  const c = clamp(s);
  return y0 + sag * 4 * c * (1 - c);
}

/** Poles that have passed, for a distance travelled on the pole layer. */
export const polesPassed = (dist: number, spacing: number) =>
  Math.max(0, Math.floor(dist / spacing));

/** 5×7 dot-matrix glyphs for the name (one string per row). */
const FONT: Record<string, readonly string[]> = {
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
};
const GLYPH_W = 5;
const GLYPH_H = 7;

/** Dot-matrix rows for a character; unknown characters are blank. */
export function glyphRows(ch: string): readonly string[] {
  return FONT[ch] ?? Array.from({ length: GLYPH_H }, () => ".....");
}

export interface NameLayout {
  scale: number;
  lines: string[];
  /** Top-left pixel of each line. */
  origins: [number, number][];
  /** Pixel bounds of the whole block. */
  top: number;
  bottom: number;
}

/**
 * Where the name goes on a W×H pixel window: the largest integer scale that
 * fits about 82% of the width, on one line if possible, else two.
 */
export function nameLayout(
  W: number,
  H: number,
  name = TRAIN_NAME,
): NameLayout {
  const widthOf = (s: string, scale: number) =>
    (s.length * (GLYPH_W + 1) - 1) * scale;
  const words = name.split(" ");
  const options: string[][] = [[name]];
  if (words.length > 1) options.push(words);
  let best: { scale: number; lines: string[] } = { scale: 1, lines: [name] };
  for (const lines of options) {
    for (let scale = 4; scale >= 1; scale -= 1) {
      const w = Math.max(...lines.map((l) => widthOf(l, scale)));
      const h = lines.length * GLYPH_H * scale + (lines.length - 1) * 3 * scale;
      if (w <= W * 0.88 && h <= H * (lines.length > 1 ? 0.4 : 0.24)) {
        if (scale > best.scale) best = { scale, lines };
        break;
      }
    }
  }
  const { scale, lines } = best;
  const top = 2 * Math.round(H * 0.05); // even: letters fill whole cells
  const origins: [number, number][] = lines.map((l, i) => [
    Math.round((W - widthOf(l, scale)) / 2),
    top + i * (GLYPH_H + 3) * scale,
  ]);
  const bottom =
    top + lines.length * GLYPH_H * scale + (lines.length - 1) * 3 * scale;
  return { scale, lines, origins, top, bottom };
}

/** Name mask: 1 on lit letter pixels, 2 on their dark outline. */
export function nameMask(W: number, H: number): Uint8Array {
  const mask = new Uint8Array(W * H);
  const { scale, lines, origins } = nameLayout(W, H);
  lines.forEach((line, li) => {
    const [ox, oy] = origins[li]!;
    for (let c = 0; c < line.length; c += 1) {
      const rows = glyphRows(line[c]!);
      for (let gy = 0; gy < GLYPH_H; gy += 1) {
        for (let gx = 0; gx < GLYPH_W; gx += 1) {
          if (rows[gy]![gx] !== "#") continue;
          for (let sy = 0; sy < scale; sy += 1) {
            for (let sx = 0; sx < scale; sx += 1) {
              const x = ox + (c * (GLYPH_W + 1) + gx) * scale + sx;
              const y = oy + gy * scale + sy;
              if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 1;
            }
          }
        }
      }
    }
  });
  // Outline: every unlit pixel touching a letter (8-neighbourhood), plus a
  // drop shadow one pixel down-right, so the letters read on any sky.
  const out = mask.slice();
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (mask[y * W + x] !== 1) continue;
      for (let dy = -1; dy <= 2; dy += 1) {
        for (let dx = -1; dx <= 2; dx += 1) {
          if ((dy === 2 || dx === 2) && (dy < 1 || dx < 1)) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          if (out[ny * W + nx] === 0) out[ny * W + nx] = 2;
        }
      }
    }
  }
  return out;
}

// --- Colours of the world ---------------------------------------------------

const C = {
  topL: hex("#c2b0ec"),
  topR: hex("#232862"),
  midL: hex("#c49ad4"),
  midR: hex("#6a5aa6"),
  lowL: hex("#e98fae"),
  lowR: hex("#f39a8c"),
  hor: hex("#ffb47e"),
  horSun: hex("#ffd896"),
  glow: hex("#ffe6b2"),
  ember: hex("#ff8a56"),
  sunCore: hex("#fff8e8"),
  sunRim: hex("#ffd27e"),
  cloudGold: hex("#fff1c8"),
  cloudOrange: hex("#ffa173"),
  cloudPink: hex("#e98aa4"),
  cloudLav: hex("#a88cc4"),
  cloudShade: hex("#5d4c84"),
  hillFar: hex("#7a66a0"),
  hillMid: hex("#3f3160"),
  bank: hex("#1a1324"),
  field: hex("#2d1f35"),
  fieldNear: hex("#120c18"),
  fieldLit: hex("#6a3a3a"),
  tree: hex("#150f1e"),
  treeLeaf: hex("#2a1e36"),
  rim: hex("#ff9454"),
  pole: hex("#0c0911"),
  poleLit: hex("#7a4038"),
  wire: hex("#1c1426"),
  gravel: hex("#241b2c"),
  name: hex("#fff4de"),
  nameWarm: hex("#ffe2b0"),
};

const mixInto = (out: Rgb, a: Rgb, b: Rgb, t: number): Rgb => {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
};

/** Sun position as fractions of the window (x, y). */
export const SUN = { u: 0.7, v: 0.56, r: 0.088 } as const;
const HORIZON = 0.64; // horizon height as a fraction of the window

/**
 * Sky colour at (u, v) in window fractions (v = 0 top, HORIZON at the
 * horizon): lavender top-left, deep blue top-right, warm at the horizon,
 * brightest around the sun.
 */
export function skyRgb(u: number, v: number, aspect: number): Rgb {
  const out: Rgb = [0, 0, 0];
  const h = clamp(v / HORIZON);
  const a: Rgb = [0, 0, 0];
  const b: Rgb = [0, 0, 0];
  const ut = smoothstep(0.05, 0.95, u);
  if (h < 0.45) {
    mixInto(a, C.topL, C.topR, ut);
    mixInto(b, C.midL, C.midR, ut);
    mixInto(out, a, b, smoothstep(0, 0.45, h));
  } else if (h < 0.78) {
    mixInto(a, C.midL, C.midR, ut);
    mixInto(b, C.lowL, C.lowR, u);
    mixInto(out, a, b, smoothstep(0.45, 0.78, h));
  } else {
    mixInto(a, C.lowL, C.lowR, u);
    const near = Math.exp(-Math.abs(u - SUN.u) * 2.6);
    mixInto(b, C.hor, C.horSun, near);
    mixInto(out, a, b, smoothstep(0.78, 1, h));
  }
  // Glow around the sun: a tight bright halo and a broad warm wash.
  const dx = (u - SUN.u) * aspect;
  const dy = v - SUN.v;
  const d = Math.sqrt(dx * dx + dy * dy * 1.6);
  const halo = Math.exp(-d / 0.09);
  const wash = Math.exp(-d / 0.35);
  mixInto(out, out, C.ember, wash * 0.28);
  mixInto(out, out, C.glow, halo * 0.75);
  return out;
}

// --- The scene ----------------------------------------------------------------

/** Pixel kinds, for the text still. */
const K = {
  sky: 0,
  cloud: 1,
  cloudLit: 2,
  sun: 3,
  hillFar: 4,
  hillMid: 5,
  lake: 6,
  glitter: 7,
  fieldFar: 8,
  field: 9,
  fieldNear: 10,
  wire: 11,
  solid: 12, // trees, poles, fence, track bed
} as const;

/** Ink of a still glyph: light (cream) or dark (silhouette). */
export const INK_LIGHT = EXTRA_BASE + nearestColor(255, 244, 222);
export const INK_DARK = EXTRA_BASE + nearestColor(10, 7, 15);

export interface TrainReadout {
  speed: number;
  poles: number;
  sway: number;
}

const STATIC_T = 7.3; // seconds into the ride shown by staticFrame

export class TrainScene implements AsciiScene {
  private W = 0;
  private H = 0;
  private hy = 0; // horizon row (pixels)
  private bankY = 0; // near shore of the lake, where the trees stand
  private M = 2; // sky margin rows above and below, for the sway
  private sky = new Float32Array(0); // RGB per pixel, rows -M..H+M
  private vignette = new Float32Array(0);
  private sheen = new Float32Array(0);
  private mask: Uint8Array = new Uint8Array(0);
  private fr = new Float32Array(0);
  private fg = new Float32Array(0);
  private fb = new Float32Array(0);
  private idx = new Uint8Array(0);
  private solid = new Uint8Array(0); // pixels drawn without dither
  private kinds = new Uint8Array(0); // what each pixel shows (K.*)
  private cloud = new Float32Array(0);
  // Per-column layer heights for the current frame.
  private hillFar = new Float32Array(0);
  private hillMid = new Float32Array(0);
  private canopyTop = new Float32Array(0);
  private canopyBot = new Float32Array(0);
  private trunk = new Uint8Array(0);
  private poleCol = new Uint8Array(0); // 1 pole, 2 its lit edge
  private wires = new Int16Array(0); // two wire rows per column (−1 none)
  private cloudTop = 0;
  private cloudBot = 0;
  private poleSpacing = 1;
  private armY = 0; // crossarm row of the poles
  // Motion.
  t = 0;
  dist = 0; // pixels travelled on the pole layer
  lean = 0;
  sway = 0;

  init(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
  }

  private build(cols: number, rows: number): void {
    const W = cols;
    const H = rows * 2;
    const M = this.M;
    this.W = W;
    this.H = H;
    this.hy = Math.round(H * HORIZON);
    this.bankY = this.hy + Math.max(4, Math.round(H * 0.12));
    this.poleSpacing = Math.round(W * 0.62);
    const n = W * H;
    this.fr = new Float32Array(n);
    this.fg = new Float32Array(n);
    this.fb = new Float32Array(n);
    this.idx = new Uint8Array(n);
    this.solid = new Uint8Array(n);
    this.kinds = new Uint8Array(n);
    this.hillFar = new Float32Array(W);
    this.hillMid = new Float32Array(W);
    this.canopyTop = new Float32Array(W);
    this.canopyBot = new Float32Array(W);
    this.trunk = new Uint8Array(W);
    this.poleCol = new Uint8Array(W);
    this.wires = new Int16Array(W * 2);
    this.cloudTop = Math.round(H * 0.12);
    this.cloudBot = Math.round(H * 0.5);
    this.cloud = new Float32Array(W * (this.cloudBot - this.cloudTop + 3));

    // Sky (static), with margin rows for the sway.
    const aspect = W / H;
    this.sky = new Float32Array(W * (H + 2 * M) * 3);
    for (let y = -M; y < H + M; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const c = skyRgb((x + 0.5) / W, (y + 0.5) / H, aspect);
        const p = ((y + M) * W + x) * 3;
        this.sky[p] = c[0];
        this.sky[p + 1] = c[1];
        this.sky[p + 2] = c[2];
      }
    }

    // Vignette (inner shadow of the frame) and a diagonal sheen on the glass.
    this.vignette = new Float32Array(n);
    this.sheen = new Float32Array(n);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const ex = Math.min(x + 0.5, W - x - 0.5) / (W * 0.12);
        const ey = Math.min(y + 0.5, H - y - 0.5) / (H * 0.16);
        const e = Math.min(clamp(ex), clamp(ey));
        this.vignette[y * W + x] = 0.62 + 0.38 * Math.sqrt(e);
        const d = (x / W) * 0.9 + (y / H) * 0.55;
        const band =
          smoothstep(0.3, 0.36, d) * (1 - smoothstep(0.4, 0.5, d)) +
          0.6 * smoothstep(0.55, 0.57, d) * (1 - smoothstep(0.58, 0.61, d));
        this.sheen[y * W + x] = band;
      }
    }

    this.mask = nameMask(W, H);
    getLut();
  }

  /** Live values for the HUD. */
  readout(): TrainReadout {
    return {
      speed: Math.round(speedAt(this.t)),
      poles: polesPassed(this.dist, this.poleSpacing),
      sway: Math.round(this.sway * 10) / 10,
    };
  }

  /** Advances the ride by dt seconds. */
  private advance(dt: number, pointer: PointerInput | null): void {
    this.t += dt;
    // Poles cross about a third of the window per second at 96 km/h.
    this.dist += dt * this.W * 0.33 * (speedAt(this.t) / 96);
    this.sway = swayAt(this.t);
    const target =
      pointer?.active && this.W > 0
        ? clamp((pointer.x / this.W) * 2 - 1, -1, 1)
        : 0;
    this.lean += (target - this.lean) * Math.min(1, dt * 2.5);
  }

  /** Per-column heights of the moving layers. */
  private layers(): void {
    const { W, H, hy, bankY, dist, lean } = this;
    const s = H / 92;
    for (let x = 0; x < W; x += 1) {
      // Far hills barely move; nearer hills a little more.
      const uf = (x + dist * 0.025 + lean * 1.5) / (W * 0.22);
      this.hillFar[x] = hy - (2 + 7 * fbm(uf, 3.7, 3, 11)) * s;
      const um = (x + dist * 0.07 + lean * 3) / (W * 0.13);
      const ridge = fbm(um, 9.1, 3, 23);
      this.hillMid[x] = hy + 0.6 - (1 + 5.5 * smoothstep(0.42, 0.8, ridge)) * s;
    }

    // Tree line on the near bank: round trees and tall poplars in clumps.
    const tu = dist * 0.36 + lean * 6;
    const sp = 7 * s + 2;
    this.canopyTop.fill(1e9);
    this.canopyBot.fill(-1e9);
    this.trunk.fill(0);
    for (let x = 0; x < W; x += 1) {
      const u = x + tu;
      const k0 = Math.floor(u / sp);
      for (let k = k0 - 3; k <= k0 + 3; k += 1) {
        // Clumps with clearings, so the lake and the sun show between.
        if (noise2(k * 0.23, 0.5, 41) < 0.5) continue;
        const cx = (k + hash2(k, 1, 5)) * sp;
        const poplar = hash2(k, 2, 5) < 0.3;
        const h =
          (poplar ? 12 + 6 * hash2(k, 3, 5) : 6 + 6 * hash2(k, 3, 5)) * s;
        const r =
          (poplar ? 1.4 + hash2(k, 4, 5) : 2.6 + 2 * hash2(k, 4, 5)) * s;
        const q = (u - cx) / r;
        if (Math.abs(q) > 1) continue;
        const prof = poplar
          ? Math.sqrt(1 - q * q) ** 0.6
          : Math.sqrt(1 - q * q);
        const crown = bankY - h;
        const span = (poplar ? h * 0.62 : h * 0.55) * prof;
        const top =
          crown + (poplar ? h * 0.38 * (1 - prof) : r * 0.9 * (1 - prof));
        const bot = top + span * (poplar ? 1.25 : 1.6);
        if (top < this.canopyTop[x]!) this.canopyTop[x] = top;
        if (bot > this.canopyBot[x]!) this.canopyBot[x] = bot;
        if (Math.abs(u - cx) < 0.5 + 0.25 * s) this.trunk[x] = 1;
      }
    }

    // Telegraph poles: fast, with three wires sagging between them.
    const P = this.poleSpacing;
    const pu = dist + lean * 10;
    const pw = W >= 150 ? 2 : 1;
    this.poleCol.fill(0);
    this.wires.fill(-1);
    const first = Math.floor(pu / P) - 1;
    const armY = Math.round(H * 0.035);
    const arm = Math.round(4 * s);
    const sag = H * 0.055;
    for (let k = first; k <= first + Math.ceil(W / P) + 2; k += 1) {
      const px = Math.round(k * P - pu);
      for (let i = 0; i < pw; i += 1) {
        const x = px + i;
        if (x >= 0 && x < W) this.poleCol[x] = i === pw - 1 ? 2 : 1;
      }
      // Two wires from the ends of this pole's arm to the next pole's.
      for (
        let x = Math.max(0, px - arm);
        x < Math.min(W, px + P - arm);
        x += 1
      ) {
        const f = (x - (px - arm)) / P;
        this.wires[x * 2] = Math.round(wireY(armY + 1, sag, f));
      }
      for (
        let x = Math.max(0, px + arm);
        x < Math.min(W, px + P + arm);
        x += 1
      ) {
        const f = (x - (px + arm)) / P;
        this.wires[x * 2 + 1] = Math.round(wireY(armY + 1, sag * 1.08, f));
      }
      // Crossarm.
      for (let x = px - arm; x <= px + pw - 1 + arm; x += 1) {
        if (x >= 0 && x < W && this.poleCol[x] === 0) this.poleCol[x] = 3;
      }
    }
    this.armY = armY;
  }

  /** Cloud density for the band, this frame. */
  private clouds(): void {
    const { W, cloudTop, cloudBot, H } = this;
    const off = this.t * 1.1 + this.dist * 0.012 + this.lean * 1;
    const s = H / 92;
    const rows = cloudBot - cloudTop + 3;
    for (let r = 0; r < rows; r += 1) {
      const y = cloudTop + r;
      const v = (y - cloudTop) / (cloudBot - cloudTop);
      // Thicker in the lower middle of the band, thin wisps above.
      const env = smoothstep(0, 0.35, v) * (1 - smoothstep(0.75, 1.05, v));
      for (let x = 0; x < W; x += 1) {
        const n = fbm((x + off) / (22 * s), y / (5.5 * s), 4, 77);
        const stretch = fbm((x + off * 0.6) / (60 * s), y / (14 * s), 2, 91);
        const d = (n * 0.8 + stretch * 0.45) * env;
        this.cloud[r * W + x] = smoothstep(0.46, 0.64, d);
      }
    }
  }

  /** Renders the RGB field for the current time. */
  private field(): void {
    this.layers();
    this.clouds();
    const { W, H, hy, bankY, M, sky, fr, fg, fb } = this;
    const oy = swayPixels(this.sway);
    const s = H / 92;
    const sunX = SUN.u * W;
    const sunY = SUN.v * H;
    const sunR = SUN.r * H;
    const tmp: Rgb = [0, 0, 0];
    const col: Rgb = [0, 0, 0];
    const t = this.t;
    const dist = this.dist;

    for (let y = 0; y < H; y += 1) {
      const wy = y + oy; // world row under this pixel
      for (let x = 0; x < W; x += 1) {
        const p = y * W + x;
        let solid = 0;
        let kind: number = K.sky;
        // Sky.
        const sp = ((clamp(wy, -M, H + M - 1) + M) * W + x) * 3;
        col[0] = sky[sp]!;
        col[1] = sky[sp + 1]!;
        col[2] = sky[sp + 2]!;

        // Sun disc, flattened a touch and striped near its foot.
        const sdx = x + 0.5 - sunX;
        const sdy = (wy + 0.5 - sunY) * 1.08;
        const sd = Math.sqrt(sdx * sdx + sdy * sdy);
        if (sd < sunR) {
          kind = K.sun;
          const k = sd / sunR;
          mixInto(tmp, C.sunCore, C.sunRim, k * k);
          const foot = sdy / sunR;
          const stripe =
            foot > 0.15 && Math.floor(wy + foot * 2) % 3 === 0 ? 0.4 : 0;
          mixInto(col, tmp, col, stripe + smoothstep(0.86, 1, k) * 0.5);
        }

        // Clouds.
        if (wy >= this.cloudTop && wy < this.cloudBot) {
          const r = wy - this.cloudTop;
          const d = this.cloud[r * W + x]!;
          if (d > 0.01) {
            const below = this.cloud[(r + 2) * W + x]!;
            // Light by distance to the sun: gold, orange, pink, lavender.
            const ld =
              Math.hypot((x - sunX) / W, ((wy - sunY) / H) * 0.8) * 2.4;
            if (ld < 0.5) mixInto(tmp, C.cloudGold, C.cloudOrange, ld / 0.5);
            else if (ld < 1.1)
              mixInto(tmp, C.cloudOrange, C.cloudPink, (ld - 0.5) / 0.6);
            else mixInto(tmp, C.cloudPink, C.cloudLav, clamp((ld - 1.1) / 0.8));
            // Undersides (thinner below) catch the low sun; thick cores
            // away from it fall into shade.
            const under = clamp((d - below) * 3);
            const core = smoothstep(0.35, 1, d) * (1 - under);
            mixInto(
              tmp,
              tmp,
              C.cloudShade,
              core * clamp(0.25 + ld * 0.35, 0, 0.7),
            );
            if (under > 0)
              mixInto(tmp, tmp, C.cloudGold, under * clamp(1 - ld));
            mixInto(col, col, tmp, Math.min(1, d * 1.6));
            if (d > 0.3 && kind === K.sky) {
              kind = under > 0.25 || ld < 0.45 ? K.cloudLit : K.cloud;
            }
          }
        }

        // Hills: far ones hazy, nearer ones darker.
        if (wy >= this.hillFar[x]! && wy <= hy) {
          const haze = 0.45 * Math.exp(-Math.abs(x - sunX) / (W * 0.25));
          mixInto(col, C.hillFar, col, haze);
          kind = K.hillFar;
        }
        if (wy >= this.hillMid[x]! && wy <= hy + 1) {
          mixInto(col, C.hillMid, col, 0.12);
          kind = K.hillMid;
        }

        // Below the horizon: the lake, then fields.
        if (wy > hy) {
          if (wy < bankY) {
            kind = K.lake;
            // Mirror of the sky, rippled, darker; a column of glitter
            // under the sun.
            const depth = (wy - hy) / (bankY - hy);
            const ripple = Math.sin(wy * 2.1 + t * 2.4) * (1 + depth * 2);
            const mx = clamp(Math.round(x + ripple), 0, W - 1);
            const my = clamp(2 * hy - wy, -M, H + M - 1);
            const rp = ((my + M) * W + mx) * 3;
            tmp[0] = sky[rp]! * 0.62;
            tmp[1] = sky[rp + 1]! * 0.58;
            tmp[2] = sky[rp + 2]! * 0.72;
            col[0] = tmp[0];
            col[1] = tmp[1];
            col[2] = tmp[2];
            const gw = sunR * (0.7 + depth * 1.3);
            const gx = Math.abs(x + 0.5 - sunX);
            if (gx < gw) {
              const sparkle = hash2(
                x,
                wy * 131 + Math.floor(t * 8 + x * 0.37),
                3,
              );
              const on = sparkle > 0.45 + (gx / gw) * 0.5;
              if (on) {
                mixInto(col, col, C.sunCore, 0.85 - depth * 0.3);
                kind = K.glitter;
              } else mixInto(col, col, C.ember, 0.35 * (1 - gx / gw));
            }
          } else {
            // Fields stream past, faster the nearer the row: a patchwork
            // of plots, furrowed, warm where the low sun rakes across.
            const near = (wy - bankY) / Math.max(1, H - bankY);
            kind =
              near < 0.3 ? K.fieldFar : near < 0.65 ? K.field : K.fieldNear;
            const speed = lerp(0.42, 1.7, near * near);
            const u = x + dist * speed + this.lean * 12 * near;
            const band = Math.floor(near * 5);
            const plotLen = 22 + near * 70 * s;
            const plot = Math.floor(u / plotLen + hash2(band, 3, 17));
            const crop = hash2(plot, band, 23);
            mixInto(col, C.field, C.fieldNear, smoothstep(0, 1, near));
            if (crop > 0.66) mixInto(col, col, C.fieldLit, 0.35 * (1 - near));
            else if (crop < 0.3) mixInto(col, col, C.hillMid, 0.45);
            const len = 2 + near * 10 * s;
            const grain = hash2(Math.floor(u / len), wy, 13);
            if ((wy + plot) % 2 === 0) mixInto(col, col, C.fieldNear, 0.35);
            const lit =
              (1 - near) ** 2 *
              0.7 *
              Math.exp(-Math.abs(x - sunX) / (W * 0.3)) *
              (0.4 + grain);
            mixInto(col, col, C.fieldLit, lit);
            if (grain > 0.9) mixInto(col, col, C.bank, 0.5);
            // A fence along the line, then blurred gravel on the track bed.
            const fu = x + dist * 1.5 + this.lean * 14;
            const fenceTop = H - 8 * s;
            if (wy >= fenceTop && wy < H - 3 * s) {
              const post = fu % (18 * s) < 1;
              const rail =
                wy === Math.round(fenceTop + s) ||
                wy === Math.round(fenceTop + 3 * s);
              if (post || rail) {
                mixInto(col, col, C.pole, 0.9);
                solid = 1;
                kind = K.solid;
              }
            }
            if (wy >= H - 3 * s) {
              kind = K.solid;
              const g = hash2(Math.floor((x + dist * 2.2) / 6), wy, 19);
              mixInto(col, C.gravel, C.fieldNear, g);
            }
          }
          if (wy === bankY || wy === bankY - 1) {
            mixInto(col, col, C.bank, 0.85);
          }
        }

        // Trees (silhouettes, backlit: warm rim on their crowns).
        const ct = this.canopyTop[x]!;
        if (wy >= ct && wy <= bankY) {
          const cb = this.canopyBot[x]!;
          if (wy <= cb || this.trunk[x]) {
            kind = K.solid;
            const leaf = hash2(
              Math.floor(x + dist * 0.36 + this.lean * 6),
              wy,
              29,
            );
            mixInto(col, C.tree, C.treeLeaf, leaf > 0.7 ? 0.8 : 0);
            if (wy < ct + 1) {
              const glow = Math.exp(-Math.abs(x - sunX) / (W * 0.18));
              mixInto(col, col, C.rim, 0.25 + 0.6 * glow);
            }
          }
        }

        // Poles and wires.
        const pc = this.poleCol[x]!;
        if (pc === 1 || pc === 2) {
          if (wy < H - 2 * s) {
            solid = 1;
            kind = K.solid;
            col[0] = C.pole[0];
            col[1] = C.pole[1];
            col[2] = C.pole[2];
            if (pc === 2) {
              const glow = Math.exp(-Math.abs(x - sunX) / (W * 0.3));
              mixInto(col, col, C.poleLit, 0.35 + 0.5 * glow);
            }
          }
        } else if (pc === 3 && (wy === this.armY || wy === this.armY + 1)) {
          solid = 1;
          kind = K.solid;
          col[0] = C.pole[0];
          col[1] = C.pole[1];
          col[2] = C.pole[2];
        }
        if (this.wires[x * 2] === wy || this.wires[x * 2 + 1] === wy) {
          mixInto(col, col, C.wire, 0.8);
          solid = 1;
          kind = K.wire;
        }

        fr[p] = col[0];
        fg[p] = col[1];
        fb[p] = col[2];
        this.solid[p] = solid;
        this.kinds[p] = kind;
      }
    }

    // Glass: vignette, sheen, and the name (does not sway).
    const scan = ((t * 0.16) % 1.6) - 0.3; // a slow glint across the letters
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = y * W + x;
        const v = this.vignette[p]!;
        const sh = this.sheen[p]! * 14;
        let r = fr[p]! * v + sh;
        let g = fg[p]! * v + sh;
        let b = fb[p]! * v + sh * 1.1;
        const m = this.mask[p]!;
        if (m === 1) {
          const u = x / W;
          const warm = clamp((u - 0.2) * 1.2);
          mixInto(tmp, C.name, C.nameWarm, warm);
          const glint = Math.exp(-(((u - scan) * 9) ** 2));
          r = lerp(r, tmp[0], 0.94) + glint * 10;
          g = lerp(g, tmp[1], 0.94) + glint * 10;
          b = lerp(b, tmp[2], 0.94) + glint * 6;
        } else if (m === 2) {
          r *= 0.42;
          g *= 0.4;
          b *= 0.5;
        }
        fr[p] = r;
        fg[p] = g;
        fb[p] = b;
      }
    }
  }

  /** Quantises the field to palette indices with an ordered dither. */
  private quantise(dither: boolean): void {
    const L = getLut();
    const { W, H, fr, fg, fb, idx, mask, solid } = this;
    const q = LUT_N / 256;
    const top = LUT_N - 1;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = y * W + x;
        // Letters stay solid; everything else is dithered.
        const d =
          dither && mask[p] !== 1 && solid[p] === 0
            ? (bayer8(x, y) - 0.5) * DITHER
            : 0;
        const r = Math.min(top, Math.max(0, Math.floor((fr[p]! + d) * q)));
        const g = Math.min(top, Math.max(0, Math.floor((fg[p]! + d) * q)));
        const b = Math.min(top, Math.max(0, Math.floor((fb[p]! + d) * q)));
        idx[p] = L[(r * LUT_N + g) * LUT_N + b]!;
      }
    }
  }

  /** Two pixels per cell: ▀ with fg = top, bg = bottom (space if equal). */
  private toGrid(grid: AsciiGrid): void {
    const { W, idx } = this;
    const rows = grid.rows;
    for (let r = 0; r < rows; r += 1) {
      for (let x = 0; x < W; x += 1) {
        const a = idx[2 * r * W + x]! + PAL_BASE;
        const b = idx[(2 * r + 1) * W + x]! + PAL_BASE;
        const i = r * W + x;
        if (a === b) grid.setCode(i, CH.space, 0, a);
        else grid.setCode(i, CH.upper, a, b);
      }
    }
  }

  update(grid: AsciiGrid, _t: number, dtMs: number, pointer: PointerInput) {
    if (grid.cols !== this.W || grid.rows * 2 !== this.H) {
      this.build(grid.cols, grid.rows);
    }
    this.advance(Math.min(0.1, Math.max(0, dtMs / 1000)), pointer);
    this.field();
    this.quantise(true);
    this.toGrid(grid);
  }

  /**
   * A still for the server, no-JS and reduced-motion view, meant to sit
   * over the window's CSS dusk gradient: two inks, light (the name, the sun,
   * lit clouds, glints on the lake; colour INK_LIGHT) and dark (silhouettes,
   * hills and fields by glyph density; INK_DARK). See `stillPaths`.
   */
  staticFrame(grid: AsciiGrid): void {
    this.build(grid.cols, grid.rows);
    this.t = 0;
    this.dist = 0;
    this.lean = 0;
    this.advance(STATIC_T, null);
    this.sway = 0;
    this.field();
    const { W, kinds, mask } = this;
    const half = (top: boolean, bottom: boolean) =>
      top && bottom ? CH.full : top ? CH.upper : bottom ? CH.lower : 0;
    for (let r = 0; r < grid.rows; r += 1) {
      for (let x = 0; x < W; x += 1) {
        const a = 2 * r * W + x;
        const b = a + W;
        const i = r * W + x;
        const ka = kinds[a]!;
        const kb = kinds[b]!;
        const set = (code: number, ink: number) =>
          grid.setCode(i, code, code === CH.space ? 0 : ink, 0);
        // Nearest layer first: the name, then silhouettes, then the rest.
        const name = half(mask[a] === 1, mask[b] === 1);
        if (name) {
          set(name, INK_LIGHT);
          continue;
        }
        if (mask[a] === 2 && mask[b] === 2) {
          set(CH.space, 0);
          continue;
        }
        const solid = half(ka === K.solid, kb === K.solid);
        if (solid) {
          set(solid, INK_DARK);
          continue;
        }
        if (ka === K.wire || kb === K.wire) {
          set(ka === K.wire ? 0x2594 : 0x2581, INK_DARK); // ▔ ▁
          continue;
        }
        const sun = half(ka === K.sun, kb === K.sun);
        if (sun) {
          set(sun, INK_LIGHT);
          continue;
        }
        switch (Math.max(ka, kb)) {
          case K.cloudLit:
            set(hash2(x, r, 3) < 0.5 ? CH.light : 0x3a, INK_LIGHT); // ░ :
            break;
          case K.cloud:
            set(hash2(x, r, 4) < 0.6 ? 0x2e : CH.light, INK_DARK); // . ░
            break;
          case K.hillFar:
          case K.fieldFar:
            set(CH.light, INK_DARK);
            break;
          case K.hillMid:
          case K.field:
            set(CH.medium, INK_DARK);
            break;
          case K.fieldNear:
            set(CH.dark, INK_DARK);
            break;
          case K.glitter:
            set(0x2550, INK_LIGHT); // ═
            break;
          case K.lake:
            set(hash2(x, r, 6) < 0.12 ? 0x7e : CH.space, INK_LIGHT); // ~
            break;
          default:
            set(CH.space, 0);
        }
      }
    }
  }
}

export function createTrainScene(): TrainScene {
  return new TrainScene();
}

/** Fill classes of the still, as SVG: an ink and a coverage pattern. */
export const STILL_FILLS = [
  "light",
  "light-25",
  "dark",
  "dark-75",
  "dark-50",
  "dark-25",
  "dark-12",
] as const;
export type StillFill = (typeof STILL_FILLS)[number];

/** Pixel fills of a still glyph: [top pixel, bottom pixel]. */
function glyphFills(
  code: number,
  light: boolean,
): [StillFill | null, StillFill | null] {
  const ink = light ? "light" : "dark";
  switch (code) {
    case CH.full:
      return [ink, ink];
    case CH.upper:
    case 0x2594: // ▔
      return [ink, null];
    case CH.lower:
    case 0x2581: // ▁
      return [null, ink];
    case 0x2550: // ═
      return [ink, null];
    case CH.dark:
      return ["dark-75", "dark-75"];
    case CH.medium:
      return ["dark-50", "dark-50"];
    case CH.light:
      return light ? ["light-25", "light-25"] : ["dark-25", "dark-25"];
    case 0x3a: // :
    case 0x7e: // ~
      return light ? ["light-25", null] : ["dark-25", null];
    case 0x2e: // .
      return [null, light ? "light-25" : "dark-12"];
    default:
      return [null, null];
  }
}

/**
 * The still as SVG path data, one path per fill: runs of pixels on a
 * cols × (rows·2) grid (one unit per pixel). Drawn over the window's CSS
 * gradient, so it renders the same with any font, and with no JS at all.
 */
export function stillPaths(grid: AsciiGrid): Record<StillFill, string> {
  createTrainScene().staticFrame(grid);
  const { cols, rows, chars, colors } = grid;
  const out = Object.fromEntries(STILL_FILLS.map((f) => [f, ""])) as Record<
    StillFill,
    string
  >;
  const row: (StillFill | null)[] = new Array<StillFill | null>(cols);
  for (let y = 0; y < rows * 2; y += 1) {
    const r = y >> 1;
    const half = y & 1;
    for (let x = 0; x < cols; x += 1) {
      const i = r * cols + x;
      row[x] = glyphFills(chars[i]!, colors[i] === INK_LIGHT)[half]!;
    }
    let x = 0;
    while (x < cols) {
      const f = row[x];
      let e = x + 1;
      while (e < cols && row[e] === f) e += 1;
      if (f) out[f] += `M${x} ${y}h${e - x}v1h${x - e}z`;
      x = e;
    }
  }
  return out;
}
