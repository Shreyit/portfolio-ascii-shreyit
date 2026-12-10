// A tiny two-layer pixel painter over a character grid:
// - a block layer of square pixels, two per cell (drawn as ▀/▄ with
//   foreground and background colours), and
// - a braille layer of square dots, 2×4 per cell (one colour per cell),
// so shapes can be drawn as shapes and turned into cells in one pass.
// Block pixels win over braille dots in the same cell.
import type { AsciiGrid } from "@/components/ascii/engine/grid";

const BRAILLE_BIT = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

/**
 * Paints one block pixel straight into a grid cell, keeping the cell's
 * other half when it is already a half/full block (so a pixel can land on
 * the photo without punching a hole in it). Other glyphs are replaced.
 */
export function overlayPixel(
  grid: AsciiGrid,
  col: number,
  halfRow: number,
  color: number,
): void {
  const x = Math.round(col);
  const hy = Math.round(halfRow);
  const y = hy >> 1;
  if (x < 0 || hy < 0 || x >= grid.cols || y >= grid.rows) return;
  const i = y * grid.cols + x;
  const code = grid.chars[i]!;
  const fg = grid.colors[i]!;
  const bg = grid.bgs[i]!;
  let top = 0;
  let bot = 0;
  if (code === 0x2580) {
    top = fg;
    bot = bg;
  } else if (code === 0x2584) {
    top = bg;
    bot = fg;
  } else if (code === 0x2588) {
    top = fg;
    bot = fg;
  } else if (code === 32) {
    top = bg;
    bot = bg;
  }
  if (hy & 1) bot = color;
  else top = color;
  if (top === bot) grid.setCode(i, 0x2588, top, 0);
  else if (top) grid.setCode(i, 0x2580, top, bot);
  else grid.setCode(i, 0x2584, bot, 0);
}

export class Raster {
  readonly cols: number;
  readonly rows: number;
  /** Block pixels, cols × rows*2; 0 = empty, else a palette index. */
  readonly px: Uint8Array;
  /** Braille bits per cell. */
  readonly dots: Uint8Array;
  /** Braille colour per cell. */
  readonly dotColor: Uint8Array;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.px = new Uint8Array(cols * rows * 2);
    this.dots = new Uint8Array(cols * rows);
    this.dotColor = new Uint8Array(cols * rows);
  }

  clear(): void {
    this.px.fill(0);
    this.dots.fill(0);
    this.dotColor.fill(0);
  }

  // --- block layer (x in columns, y in half rows) ---------------------------

  pset(x: number, y: number, color: number): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.cols || yi >= this.rows * 2) return;
    this.px[yi * this.cols + xi] = color;
  }

  /** Fills [x0, x1) × [y0, y1), in pixels (rounded). */
  rect(x0: number, y0: number, x1: number, y1: number, color: number): void {
    const xa = Math.max(0, Math.round(x0));
    const xb = Math.min(this.cols, Math.round(x1));
    const ya = Math.max(0, Math.round(y0));
    const yb = Math.min(this.rows * 2, Math.round(y1));
    for (let y = ya; y < yb; y += 1) {
      this.px.fill(color, y * this.cols + xa, y * this.cols + Math.max(xa, xb));
    }
  }

  /** Fills an ellipse centred on (cx, cy), radii in pixels. */
  ellipse(cx: number, cy: number, rx: number, ry: number, color: number): void {
    const ya = Math.max(0, Math.floor(cy - ry));
    const yb = Math.min(this.rows * 2 - 1, Math.ceil(cy + ry));
    for (let y = ya; y <= yb; y += 1) {
      const dy = (y + 0.5 - cy) / ry;
      if (dy * dy > 1) continue;
      const half = rx * Math.sqrt(1 - dy * dy);
      const xa = Math.max(0, Math.round(cx - half));
      const xb = Math.min(this.cols, Math.round(cx + half));
      if (xb > xa) this.px.fill(color, y * this.cols + xa, y * this.cols + xb);
    }
  }

  // --- braille layer (x in dots, 2 per column; y in dots, 4 per row) --------

  /** Lights a dot; a negative colour clears it instead (to carve gaps). */
  dot(x: number, y: number, color: number): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.cols * 2 || yi >= this.rows * 4) return;
    const cell = (yi >> 2) * this.cols + (xi >> 1);
    const bit = BRAILLE_BIT[yi & 3]![xi & 1]!;
    if (color < 0) {
      this.dots[cell] = this.dots[cell]! & ~bit;
      return;
    }
    this.dots[cell] = this.dots[cell]! | bit;
    this.dotColor[cell] = color;
  }

  dotRect(x0: number, y0: number, x1: number, y1: number, color: number): void {
    for (let y = Math.round(y0); y < Math.round(y1); y += 1) {
      for (let x = Math.round(x0); x < Math.round(x1); x += 1) {
        this.dot(x, y, color);
      }
    }
  }

  dotEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: number,
  ): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
      const dy = (y + 0.5 - cy) / ry;
      if (dy * dy > 1) continue;
      const half = rx * Math.sqrt(1 - dy * dy);
      for (let x = Math.round(cx - half); x < Math.round(cx + half); x += 1) {
        this.dot(x, y, color);
      }
    }
  }

  /**
   * Writes every painted cell in rows [rowStart, rowEnd) to the grid (cells
   * with nothing painted are left as they are).
   */
  flush(grid: AsciiGrid, rowStart = 0, rowEnd = this.rows): void {
    const cols = Math.min(this.cols, grid.cols);
    for (let row = Math.max(0, rowStart); row < rowEnd; row += 1) {
      if (row >= grid.rows) break;
      for (let col = 0; col < cols; col += 1) {
        const top = this.px[row * 2 * this.cols + col]!;
        const bot = this.px[(row * 2 + 1) * this.cols + col]!;
        const cell = row * grid.cols + col;
        if (top || bot) {
          if (top && bot) {
            if (top === bot) grid.setCode(cell, 0x2588, top, 0);
            else grid.setCode(cell, 0x2580, top, bot);
          } else if (top) grid.setCode(cell, 0x2580, top, 0);
          else grid.setCode(cell, 0x2584, bot, 0);
          continue;
        }
        const bits = this.dots[row * this.cols + col]!;
        if (bits) {
          grid.setCode(
            cell,
            0x2800 + bits,
            this.dotColor[row * this.cols + col]!,
            0,
          );
        }
      }
    }
  }
}
