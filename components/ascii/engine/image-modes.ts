import type { AsciiGrid } from "./grid";

/** How an image is drawn into character cells. */
export type RenderMode =
  | "detailed" // fine density ramp
  | "standard" // classic ramp
  | "blocks" // ▀/▄ half blocks: two square colour pixels per cell
  | "braille" // 2×4 dots per cell, ordered dither
  | "dots" // braille density ramp, no dither: soft stipple
  | "binary"; // 0/1

export const RENDER_MODES: readonly RenderMode[] = [
  "detailed",
  "standard",
  "blocks",
  "braille",
  "dots",
  "binary",
];

const RAMPS = {
  detailed: " .'`:,;-~=+*!?ilIcoxzYUJ#%&8B@$",
  standard: " .:-=+*#%@",
} as const;
// Braille patterns ordered by how many dots they light (density ramp).
const DOT_RAMP = [0x00, 0x40, 0x44, 0x46, 0x66, 0x76, 0x77, 0xf7, 0xff];
// Unicode braille bit for each (column, row) of the 2×4 dot cell.
const BRAILLE_BIT = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

/** An RGBA bitmap, e.g. from ImageData. */
export interface Bitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Maps RGB to the nearest colour of a fixed palette through a 32³ lookup
 * table, built once per palette (32 KB), so per-pixel matching is O(1).
 */
export class PaletteLut {
  private readonly lut = new Uint8Array(32 * 32 * 32);
  private readonly rgb: [number, number, number][];

  constructor(
    hexes: readonly string[],
    /** Renderer palette index of hexes[0] (e.g. EXTRA_BASE). */
    readonly base: number,
  ) {
    this.rgb = hexes.map((h) => {
      const n = parseInt(h.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    });
    for (let r = 0; r < 32; r += 1) {
      for (let g = 0; g < 32; g += 1) {
        for (let b = 0; b < 32; b += 1) {
          this.lut[(r << 10) | (g << 5) | b] = this.nearest(
            r * 8 + 4,
            g * 8 + 4,
            b * 8 + 4,
          );
        }
      }
    }
  }

  private nearest(r: number, g: number, b: number): number {
    let best = 0;
    let bestD = Infinity;
    this.rgb.forEach(([pr, pg, pb], i) => {
      // Weighted for perceived brightness.
      const d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  index(r: number, g: number, b: number): number {
    return this.base + this.lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]!;
  }
}

export interface RenderOptions {
  mode: RenderMode;
  lut: PaletteLut;
  /** Target rectangle in cells. */
  x: number;
  y: number;
  cols: number;
  rows: number;
  /** Brightness lift/cut applied before the ramp, -1..1. */
  exposure?: number;
  /** Pixels with less alpha than this are background (0..255). */
  alphaCut?: number;
  /** Only draw rows [rowStart, rowEnd) of the rectangle (for wipes). */
  rowStart?: number;
  rowEnd?: number;
  /**
   * Gamma lift for glyph modes (0..1, lower = brighter shadows). Glyphs are
   * light on a dark page, so dark hair and skin would vanish without it.
   * Blocks paint real pixels and are not lifted.
   */
  lift?: number;
}

/** Gamma tables, cached per lift value (256 bytes each). */
const LIFT = new Map<number, Uint8Array>();
function liftTable(gamma: number): Uint8Array {
  let t = LIFT.get(gamma);
  if (!t) {
    t = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) {
      t[i] = Math.round(255 * Math.pow(i / 255, gamma));
    }
    LIFT.set(gamma, t);
  }
  return t;
}

/**
 * Draws a bitmap into a rectangle of the grid in the given mode. Cells the
 * image leaves transparent are left untouched, so it composites over what
 * the caller drew first. Allocation-free per call.
 */
export function renderBitmap(
  grid: AsciiGrid,
  bmp: Bitmap,
  opts: RenderOptions,
): void {
  const { mode, lut, x: ox, y: oy, cols, rows } = opts;
  const exposure = opts.exposure ?? 0;
  const alphaCut = opts.alphaCut ?? 96;
  const { width, height, data } = bmp;
  const curve = liftTable(mode === "blocks" ? 1 : (opts.lift ?? 0.55));
  // Sub-samples per cell: braille/dots need 2×4, blocks 1×2, text 1×2.
  const sx = mode === "braille" || mode === "dots" ? 2 : 1;
  const sy = mode === "braille" || mode === "dots" ? 4 : 2;
  const pw = width / (cols * sx);
  const ph = height / (rows * sy);

  // Sample one sub-pixel: returns alpha, writes rgb+luma into `px`.
  const px = { r: 0, g: 0, b: 0, l: 0 };
  const sample = (cx: number, cy: number): number => {
    const ix = Math.min(width - 1, Math.floor((cx + 0.5) * pw));
    const iy = Math.min(height - 1, Math.floor((cy + 0.5) * ph));
    const i = (iy * width + ix) * 4;
    px.r = curve[data[i]!]!;
    px.g = curve[data[i + 1]!]!;
    px.b = curve[data[i + 2]!]!;
    px.l = Math.min(
      1,
      Math.max(
        0,
        (0.2126 * px.r + 0.7152 * px.g + 0.0722 * px.b) / 255 + exposure,
      ),
    );
    return data[i + 3]!;
  };

  const rowEnd = Math.min(rows, opts.rowEnd ?? rows);
  for (let row = Math.max(0, opts.rowStart ?? 0); row < rowEnd; row += 1) {
    const gy = oy + row;
    if (gy < 0 || gy >= grid.rows) continue;
    for (let col = 0; col < cols; col += 1) {
      const gx = ox + col;
      if (gx < 0 || gx >= grid.cols) continue;
      const cell = gy * grid.cols + gx;

      if (mode === "blocks") {
        const ta = sample(col, row * 2);
        const top = ta >= alphaCut ? lut.index(px.r, px.g, px.b) : -1;
        const ba = sample(col, row * 2 + 1);
        const bot = ba >= alphaCut ? lut.index(px.r, px.g, px.b) : -1;
        if (top < 0 && bot < 0) continue;
        if (top >= 0 && bot >= 0) grid.setCode(cell, 0x2580, top, bot);
        else if (top >= 0) grid.setCode(cell, 0x2580, top, 0);
        else grid.setCode(cell, 0x2584, bot, 0);
        continue;
      }

      if (mode === "braille" || mode === "dots") {
        let bits = 0;
        let lit = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        let lum = 0;
        let solid = 0;
        for (let dy = 0; dy < 4; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            if (sample(col * 2 + dx, row * 4 + dy) < alphaCut) continue;
            solid += 1;
            lum += px.l;
            r += px.r;
            g += px.g;
            b += px.b;
            const t = BAYER4[((row * 4 + dy) & 3) * 4 + ((col * 2 + dx) & 3)]!;
            // Dots are light on a dark page: brighter pixels light up.
            if (px.l > t * 0.7 + 0.08) {
              bits |= BRAILLE_BIT[dy]![dx]!;
              lit += 1;
            }
          }
        }
        if (solid === 0) continue;
        if (mode === "dots") {
          const k = Math.round((lum / solid) * (DOT_RAMP.length - 1));
          bits = DOT_RAMP[Math.max(1, k)]!;
        } else if (lit === 0) {
          bits = 0x40; // keep the silhouette: one dot minimum
        }
        grid.setCode(
          cell,
          0x2800 + bits,
          lut.index(r / solid, g / solid, b / solid),
          0,
        );
        continue;
      }

      // Text ramps and binary: average the cell's two samples.
      const a1 = sample(col, row * 2);
      const r1 = px.r;
      const g1 = px.g;
      const b1 = px.b;
      const l1 = px.l;
      const a2 = sample(col, row * 2 + 1);
      if (a1 < alphaCut && a2 < alphaCut) continue;
      const l = (l1 + px.l) / 2;
      const color = lut.index(
        (r1 + px.r) / 2,
        (g1 + px.g) / 2,
        (b1 + px.b) / 2,
      );
      let code: number;
      if (mode === "binary") {
        code = l > 0.42 ? 49 : 48;
      } else {
        const ramp = RAMPS[mode];
        // Never sparse inside the figure: the bottom third of the ramp is
        // for the page, not the subject.
        const floor = Math.floor(ramp.length / 3);
        const k = floor + Math.floor(l * (ramp.length - floor));
        code = ramp.charCodeAt(Math.min(ramp.length - 1, k));
      }
      grid.setCode(cell, code, color, 0);
    }
  }
}
