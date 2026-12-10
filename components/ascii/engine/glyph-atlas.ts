export interface GlyphRect {
  sx: number;
  sy: number;
}

export type AtlasCanvas = OffscreenCanvas | HTMLCanvasElement;
type AtlasContext =
  OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type CanvasFactory = (width: number, height: number) => AtlasCanvas;

export interface AtlasOptions {
  slotWidth: number; // device px
  slotHeight: number; // device px
  baseline: number; // device px from slot top
  glyphOffsetX: number; // device px
  /** Exact (fractional) cell size, for centring box-drawing strokes. */
  cellWidth: number; // device px
  cellHeight: number; // device px
  fontFamily: string;
  fontPx: number; // device px
  colors: readonly string[]; // palette by index
  createCanvas?: CanvasFactory;
}

export const MAX_ATLAS_SIZE = 2048;
// Wide rows: spectrum scenes use thousands of (char, colour) pairs, and only
// the height grows, so the width sets the capacity (128 × 64+ rows).
const INITIAL_SLOTS_PER_ROW = 128;
const INITIAL_ROWS = 4;

function defaultCanvas(width: number, height: number): AtlasCanvas {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Pre-rendered (char, colour) glyphs. Starts small and doubles its height
 * on demand up to MAX_ATLAS_SIZE, so a scene using a 10-character ramp in
 * 3 colours costs a few KB rather than a fixed 16 MB surface.
 */
export class GlyphAtlas {
  private canvas: AtlasCanvas;
  private ctx: AtlasContext;
  private readonly glyphs = new Map<number, GlyphRect | null>();
  private readonly options: AtlasOptions;
  private readonly createCanvas: CanvasFactory;
  private cursorX = 0;
  private cursorY = 0;

  constructor(options: AtlasOptions) {
    this.options = options;
    this.createCanvas = options.createCanvas ?? defaultCanvas;
    const width = Math.min(
      MAX_ATLAS_SIZE,
      options.slotWidth * INITIAL_SLOTS_PER_ROW,
    );
    const height = Math.min(MAX_ATLAS_SIZE, options.slotHeight * INITIAL_ROWS);
    this.canvas = this.createCanvas(width, height);
    this.ctx = this.context(this.canvas);
  }

  get source(): AtlasCanvas {
    return this.canvas;
  }

  get size(): { width: number; height: number } {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /** Returns the slot for a glyph, rendering it on first use; null if full. */
  get(charCode: number, colorIndex: number): GlyphRect | null {
    const key = charCode * 256 + colorIndex;
    const cached = this.glyphs.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const rect = this.place();
    if (rect) {
      this.draw(rect, charCode, colorIndex);
    }
    this.glyphs.set(key, rect);
    return rect;
  }

  private place(): GlyphRect | null {
    const { slotWidth, slotHeight } = this.options;
    if (this.cursorX + slotWidth > this.canvas.width) {
      this.cursorX = 0;
      this.cursorY += slotHeight;
    }
    if (this.cursorY + slotHeight > this.canvas.height && !this.grow()) {
      return null;
    }
    const rect = { sx: this.cursorX, sy: this.cursorY };
    this.cursorX += slotWidth;
    return rect;
  }

  private grow(): boolean {
    const height = Math.min(MAX_ATLAS_SIZE, this.canvas.height * 2);
    if (
      height <= this.canvas.height ||
      this.cursorY + this.options.slotHeight > height
    ) {
      return false;
    }
    const next = this.createCanvas(this.canvas.width, height);
    const ctx = this.context(next);
    ctx.drawImage(this.canvas, 0, 0);
    this.canvas = next;
    this.ctx = ctx;
    return true;
  }

  private draw(rect: GlyphRect, charCode: number, colorIndex: number): void {
    const o = this.options;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.sx, rect.sy, o.slotWidth, o.slotHeight);
    ctx.clip();
    ctx.fillStyle = o.colors[colorIndex] ?? o.colors[0] ?? "#888";
    if (charCode >= 0x2800 && charCode <= 0x28ff) {
      drawBraille(ctx, rect, charCode - 0x2800, o);
      ctx.restore();
      return;
    }
    const block = BLOCK_ELEMENTS[charCode];
    if (block !== undefined) {
      drawBlock(ctx, rect, block, o);
      ctx.restore();
      return;
    }
    const box = BOX_DRAWING[charCode];
    if (box !== undefined) {
      drawBox(ctx, rect, box, o);
      ctx.restore();
      return;
    }
    ctx.font = `${o.fontPx}px ${o.fontFamily}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      String.fromCharCode(charCode),
      rect.sx + o.glyphOffsetX,
      rect.sy + o.baseline,
    );
    ctx.restore();
  }

  private context(canvas: AtlasCanvas): AtlasContext {
    const ctx = canvas.getContext("2d") as AtlasContext | null;
    if (!ctx) {
      throw new Error("GlyphAtlas: 2d context unavailable");
    }
    return ctx;
  }
}

const UP = 1;
const DOWN = 2;
const LEFT = 4;
const RIGHT = 8;

/**
 * Light box-drawing characters, drawn as strokes that run to the slot edges
 * instead of font glyphs: glyph outlines rarely fill a cell exactly, which
 * leaves hairline gaps between rows and columns.
 */
export const BOX_DRAWING: Record<number, number> = {
  0x2500: LEFT | RIGHT, // ─
  0x2502: UP | DOWN, // │
  0x250c: DOWN | RIGHT, // ┌
  0x2510: DOWN | LEFT, // ┐
  0x2514: UP | RIGHT, // └
  0x2518: UP | LEFT, // ┘
  0x251c: UP | DOWN | RIGHT, // ├
  0x2524: UP | DOWN | LEFT, // ┤
  0x252c: LEFT | RIGHT | DOWN, // ┬
  0x2534: LEFT | RIGHT | UP, // ┴
  0x253c: UP | DOWN | LEFT | RIGHT, // ┼
};

function drawBox(
  ctx: AtlasContext,
  rect: GlyphRect,
  mask: number,
  o: AtlasOptions,
): void {
  const t = Math.max(1, Math.round(o.fontPx * 0.075));
  const cx = Math.round(rect.sx + o.cellWidth / 2 - t / 2);
  const cy = Math.round(rect.sy + o.cellHeight / 2 - t / 2);
  const right = rect.sx + o.slotWidth;
  const bottom = rect.sy + o.slotHeight;
  if (mask & LEFT) ctx.fillRect(rect.sx, cy, cx + t - rect.sx, t);
  if (mask & RIGHT) ctx.fillRect(cx, cy, right - cx, t);
  if (mask & UP) ctx.fillRect(cx, rect.sy, t, cy + t - rect.sy);
  if (mask & DOWN) ctx.fillRect(cx, cy, t, bottom - cy);
}

const TL = 1;
const TR = 2;
const BL = 4;
const BR = 8;

/**
 * Block elements as quadrant masks, painted as rectangles out to the slot
 * edges so they tile without seams. With a cell background, `▀`/`▄` make
 * each cell two square pixels (cells are 0.6 × 1.2 em).
 */
export const BLOCK_ELEMENTS: Record<number, number> = {
  0x2580: TL | TR, // ▀
  0x2584: BL | BR, // ▄
  0x2588: TL | TR | BL | BR, // █
  0x258c: TL | BL, // ▌
  0x2590: TR | BR, // ▐
  0x2596: BL, // ▖
  0x2597: BR, // ▗
  0x2598: TL, // ▘
  0x2599: TL | BL | BR, // ▙
  0x259a: TL | BR, // ▚
  0x259b: TL | TR | BL, // ▛
  0x259c: TL | TR | BR, // ▜
  0x259d: TR, // ▝
  0x259e: TR | BL, // ▞
  0x259f: TR | BL | BR, // ▟
};

function drawBlock(
  ctx: AtlasContext,
  rect: GlyphRect,
  mask: number,
  o: AtlasOptions,
): void {
  const midX = Math.round(o.cellWidth / 2);
  const midY = Math.round(o.cellHeight / 2);
  const w = o.slotWidth;
  const h = o.slotHeight;
  if (mask & TL) ctx.fillRect(rect.sx, rect.sy, midX, midY);
  if (mask & TR) ctx.fillRect(rect.sx + midX, rect.sy, w - midX, midY);
  if (mask & BL) ctx.fillRect(rect.sx, rect.sy + midY, midX, h - midY);
  if (mask & BR)
    ctx.fillRect(rect.sx + midX, rect.sy + midY, w - midX, h - midY);
}

// Braille dot bits → (column, row) in the 2×4 cell grid (Unicode order).
const BRAILLE_DOTS: readonly [number, number][] = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 0],
  [1, 1],
  [1, 2],
  [0, 3],
  [1, 3],
];

/**
 * Braille patterns (U+2800–U+28FF), painted as dots on a 2×4 grid filling
 * the cell, so braille art renders exactly whatever font is loaded.
 */
export function drawBraille(
  ctx: AtlasContext,
  rect: GlyphRect,
  bits: number,
  o: AtlasOptions,
): void {
  const stepX = o.cellWidth / 2;
  const stepY = o.cellHeight / 4;
  const r = Math.max(0.6, Math.min(stepX, stepY) * 0.36);
  ctx.beginPath();
  BRAILLE_DOTS.forEach(([col, row], i) => {
    if (!(bits & (1 << i))) return;
    const x = rect.sx + stepX * (col + 0.5);
    const y = rect.sy + stepY * (row + 0.5);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  });
  ctx.fill();
}

// Shared, reference-counted atlases: instances with the same font size, cell
// size and palette draw from one surface; it is freed when the last releases.
const shared = new Map<string, { atlas: GlyphAtlas; refs: number }>();

export function atlasKey(options: AtlasOptions): string {
  return [
    options.fontFamily,
    options.fontPx.toFixed(3),
    options.slotWidth,
    options.slotHeight,
    options.baseline.toFixed(3),
    options.glyphOffsetX.toFixed(3),
    options.cellWidth.toFixed(3),
    options.cellHeight.toFixed(3),
    options.colors.join(","),
  ].join("|");
}

export function acquireAtlas(options: AtlasOptions): {
  atlas: GlyphAtlas;
  release: () => void;
} {
  const key = atlasKey(options);
  let entry = shared.get(key);
  if (!entry) {
    entry = { atlas: new GlyphAtlas(options), refs: 0 };
    shared.set(key, entry);
  }
  entry.refs += 1;
  let released = false;
  return {
    atlas: entry.atlas,
    release: () => {
      if (released) {
        return;
      }
      released = true;
      const current = shared.get(key);
      if (current && --current.refs <= 0) {
        shared.delete(key);
      }
    },
  };
}

/** Test helper: number of live shared atlases. */
export function sharedAtlasCount(): number {
  return shared.size;
}
