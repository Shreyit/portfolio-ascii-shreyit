import { AsciiGrid } from "./grid";
import { acquireAtlas, type GlyphAtlas } from "./glyph-atlas";
import { cellSpan, computeLayout, type CellLayout } from "./layout";
import { measureFont, type FontMetrics } from "./metrics";
import { onThemeChange, readPalette, type Palette } from "./palette";

export interface CanvasRendererOptions {
  fontFamily: string;
  maxDpr?: number;
  /** Clear cells to transparent instead of painting the page background. */
  transparent?: boolean;
  /** Colours appended after the theme palette, from index EXTRA_BASE. */
  extraColors?: readonly string[];
  /**
   * Read theme tokens from the canvas element rather than <html>, so CSS
   * can give one canvas its own palette (e.g. night scenes in light mode).
   */
  localPalette?: boolean;
}

export interface RendererStats {
  frames: number;
  cellsDrawn: number;
  lastFrameMs: number;
}

/**
 * Draws an AsciiGrid onto a canvas that exactly fills a CSS box. Only dirty
 * cells are drawn; resize, DPR and theme changes trigger a full redraw.
 */
export class CanvasRenderer {
  readonly stats: RendererStats = { frames: 0, cellsDrawn: 0, lastFrameMs: 0 };

  private readonly canvas: HTMLCanvasElement;
  private readonly grid: AsciiGrid;
  private readonly fontFamily: string;
  private readonly maxDpr: number;
  private readonly transparent: boolean;
  private readonly extraColors: readonly string[];
  private readonly localPalette: boolean;
  private ctx: CanvasRenderingContext2D | null = null;
  private font: FontMetrics | null = null;
  private layout: CellLayout | null = null;
  private palette: Palette | null = null;
  private atlas: GlyphAtlas | null = null;
  private releaseAtlas: (() => void) | null = null;
  private cssSize = { width: 0, height: 0 };
  private unsubscribeTheme: (() => void) | null = null;
  private dprMedia: MediaQueryList | null = null;
  private destroyed = false;
  // What is actually on the canvas, per cell. Scenes often clear and
  // rebuild the whole grid each frame, which marks every cell dirty even
  // when nothing changed; comparing against this skips those redraws.
  private drawnChars: Uint16Array;
  private drawnColors: Uint8Array;
  private drawnBgs: Uint8Array;

  constructor(
    canvas: HTMLCanvasElement,
    grid: AsciiGrid,
    options: CanvasRendererOptions,
  ) {
    this.canvas = canvas;
    this.grid = grid;
    this.drawnChars = new Uint16Array(grid.cols * grid.rows).fill(0xffff);
    this.drawnColors = new Uint8Array(grid.cols * grid.rows);
    this.drawnBgs = new Uint8Array(grid.cols * grid.rows);
    this.fontFamily = options.fontFamily;
    this.maxDpr = options.maxDpr ?? 2;
    this.transparent = options.transparent ?? false;
    this.extraColors = options.extraColors ?? [];
    this.localPalette = options.localPalette ?? false;
  }

  private readPalette(): Palette {
    const palette = readPalette(
      this.localPalette ? this.canvas : document.documentElement,
    );
    return { ...palette, colors: [...palette.colors, ...this.extraColors] };
  }

  /** Measures the font and lays out for the given CSS box. */
  async init(cssWidth: number, cssHeight: number): Promise<void> {
    this.font = await measureFont(this.fontFamily);
    if (this.destroyed) {
      return;
    }
    this.ctx = this.canvas.getContext("2d", { alpha: this.transparent });
    this.palette = this.readPalette();
    this.unsubscribeTheme = onThemeChange(() => this.refreshPalette());
    this.resize(cssWidth, cssHeight);
  }

  /** Re-fits the canvas to a new CSS box (also used for DPR changes). */
  resize(cssWidth: number, cssHeight: number): void {
    if (this.destroyed || !this.font) {
      return;
    }
    this.cssSize = { width: cssWidth, height: cssHeight };
    const layout = computeLayout({
      cssWidth,
      cssHeight,
      cols: this.grid.cols,
      rows: this.grid.rows,
      devicePixelRatio: window.devicePixelRatio,
      maxDpr: this.maxDpr,
      font: this.font,
    });
    if (!layout) {
      return;
    }
    const changed =
      !this.layout ||
      layout.canvasWidth !== this.layout.canvasWidth ||
      layout.canvasHeight !== this.layout.canvasHeight;
    if (!changed) {
      return;
    }
    this.layout = layout;
    // Setting the backing size clears the canvas.
    this.canvas.width = layout.canvasWidth;
    this.canvas.height = layout.canvasHeight;
    this.watchDpr();
    this.rebuildAtlas();
    this.fullRedraw();
  }

  render(): void {
    const start = performance.now();
    const { ctx, layout, palette, atlas } = this;
    if (!ctx || !layout || !palette) {
      return;
    }
    const { chars, colors, bgs } = this.grid;

    const drawnChars = this.drawnChars;
    const drawnColors = this.drawnColors;
    const drawnBgs = this.drawnBgs;
    let drawn = 0;
    this.grid.forEachDirty((x, y, i) => {
      if (
        drawnChars[i] === chars[i] &&
        drawnColors[i] === colors[i] &&
        drawnBgs[i] === bgs[i]
      )
        return;
      drawnChars[i] = chars[i]!;
      drawnColors[i] = colors[i]!;
      drawnBgs[i] = bgs[i]!;
      drawn += 1;
      const [dx, dw] = cellSpan(x, layout.cellWidth);
      const [dy, dh] = cellSpan(y, layout.cellHeight);
      const bg = bgs[i]!;
      if (bg !== 0) {
        ctx.fillStyle = palette.colors[bg] ?? palette.bg;
        ctx.fillRect(dx, dy, dw, dh);
      } else if (this.transparent) {
        ctx.clearRect(dx, dy, dw, dh);
      } else {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(dx, dy, dw, dh);
      }

      const code = chars[i]!;
      if (code === 32) {
        return; // space: background only
      }
      const color = colors[i]!;
      const rect = atlas?.get(code, color) ?? null;
      if (rect && atlas) {
        // Source and destination are the same size: no resampling blur.
        ctx.drawImage(atlas.source, rect.sx, rect.sy, dw, dh, dx, dy, dw, dh);
      } else {
        ctx.font = `${layout.fontPx}px ${this.fontFamily}`;
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = palette.colors[color] ?? palette.colors[0] ?? "#888";
        ctx.fillText(
          String.fromCharCode(code),
          dx + layout.glyphOffsetX,
          dy + layout.baseline,
        );
      }
    });

    this.stats.cellsDrawn += drawn;
    this.grid.clearDirty();
    this.stats.frames += 1;
    this.stats.lastFrameMs = performance.now() - start;
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribeTheme?.();
    this.unsubscribeTheme = null;
    this.dprMedia?.removeEventListener("change", this.onDprChange);
    this.dprMedia = null;
    this.releaseAtlas?.();
    this.releaseAtlas = null;
    this.atlas = null;
    this.ctx = null;
  }

  private refreshPalette(): void {
    if (this.destroyed) {
      return;
    }
    this.palette = this.readPalette();
    this.rebuildAtlas();
    this.fullRedraw();
  }

  private rebuildAtlas(): void {
    const { layout, palette } = this;
    if (!layout || !palette) {
      return;
    }
    const next = acquireAtlas({
      slotWidth: layout.slotWidth,
      slotHeight: layout.slotHeight,
      baseline: layout.baseline,
      glyphOffsetX: layout.glyphOffsetX,
      cellWidth: layout.cellWidth,
      cellHeight: layout.cellHeight,
      fontFamily: this.fontFamily,
      fontPx: layout.fontPx,
      colors: palette.colors,
    });
    // Acquire before releasing so a shared atlas is not freed and rebuilt.
    this.releaseAtlas?.();
    this.atlas = next.atlas;
    this.releaseAtlas = next.release;
  }

  private fullRedraw(): void {
    this.drawnChars.fill(0xffff);
    if (this.ctx && this.palette) {
      if (this.transparent) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      } else {
        this.ctx.fillStyle = this.palette.bg;
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }
    this.grid.markAllDirty();
  }

  private watchDpr(): void {
    // Query the real (uncapped) ratio: it flips to false when the window
    // moves to a screen with a different density.
    this.dprMedia?.removeEventListener("change", this.onDprChange);
    this.dprMedia = window.matchMedia(
      `(resolution: ${window.devicePixelRatio}dppx)`,
    );
    this.dprMedia.addEventListener("change", this.onDprChange);
  }

  private readonly onDprChange = () => {
    // Force a relayout at the same CSS size with the new device ratio.
    this.layout = null;
    this.resize(this.cssSize.width, this.cssSize.height);
  };
}
