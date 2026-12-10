import { describe, expect, it } from "vitest";
import { AsciiGrid } from "./grid";
import {
  PaletteLut,
  RENDER_MODES,
  renderBitmap,
  type Bitmap,
} from "./image-modes";

const BASE = 200;
const lut = new PaletteLut(["#000000", "#ffffff", "#ff0000"], BASE);

/** 4×8 bitmap: left half opaque white, right half transparent. */
function halfWhite(): Bitmap {
  const width = 4;
  const height = 8;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < 2; x += 1)
      data.set([255, 255, 255, 255], (y * width + x) * 4);
  }
  return { width, height, data };
}

describe("PaletteLut", () => {
  it("maps colours to the nearest palette entry, offset by base", () => {
    expect(lut.index(250, 250, 250)).toBe(BASE + 1);
    expect(lut.index(230, 10, 10)).toBe(BASE + 2);
    expect(lut.index(5, 5, 5)).toBe(BASE);
  });
});

describe("renderBitmap", () => {
  it("leaves transparent cells untouched in every mode", () => {
    for (const mode of RENDER_MODES) {
      const grid = new AsciiGrid(2, 2);
      grid.fill("x", 7);
      renderBitmap(grid, halfWhite(), {
        mode,
        lut,
        x: 0,
        y: 0,
        cols: 2,
        rows: 2,
      });
      expect(grid.get(1, 0)).toEqual({ char: "x", color: 7, bg: 0 });
      expect(grid.get(0, 0)?.char).not.toBe("x");
    }
  });

  it("blocks paint two pixels per cell with fg and bg", () => {
    const grid = new AsciiGrid(2, 2);
    renderBitmap(grid, halfWhite(), {
      mode: "blocks",
      lut,
      x: 0,
      y: 0,
      cols: 2,
      rows: 2,
    });
    expect(grid.get(0, 0)).toEqual({
      char: "▀",
      color: BASE + 1,
      bg: BASE + 1,
    });
  });

  it("braille lights dots for bright pixels", () => {
    const grid = new AsciiGrid(1, 1);
    const bmp = halfWhite();
    renderBitmap(
      grid,
      { ...bmp, width: 4 },
      { mode: "braille", lut, x: 0, y: 0, cols: 1, rows: 1 },
    );
    const code = grid.chars[0]!;
    expect(code).toBeGreaterThan(0x2800);
    expect(code).toBeLessThanOrEqual(0x28ff);
  });

  it("only draws the requested row band", () => {
    const grid = new AsciiGrid(2, 2);
    renderBitmap(grid, halfWhite(), {
      mode: "binary",
      lut,
      x: 0,
      y: 0,
      cols: 2,
      rows: 2,
      rowStart: 1,
    });
    expect(grid.get(0, 0)?.char).toBe(" ");
    expect(grid.get(0, 1)?.char).toBe("1");
  });
});
