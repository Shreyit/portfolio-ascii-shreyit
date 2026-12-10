import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { PaletteLut } from "@/components/ascii/engine/image-modes";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import { AVATAR_PALETTE } from "@/components/hero/avatar-frames";
import { CROWD, INTERACTIVE, armUp, type CrowdFrame } from "./crowd";
import { PRESS_QA } from "./qa";
import { overlayPixel, Raster } from "./raster";
import { STAGE_COLS, STAGE_ROWS } from "./stage-layout";
import {
  AVATAR_SLOTS,
  reducePalette,
  stageColors,
  toneIndex,
} from "./stage-palette";
import {
  createPressInput,
  createPressScene,
  meterLevels,
  WORDMARK_CELLS,
} from "./stage-scene";

const CALM: CrowdFrame = {
  asking: null,
  hover: null,
  flutter: null,
  flashes: new Map(),
};

describe("stage palette", () => {
  it("fits the avatar, tones and inks in the renderer's 82 extra slots", () => {
    const { colors, avatar } = stageColors(AVATAR_PALETTE, () => null);
    expect(colors).toHaveLength(82);
    expect(avatar.length).toBeLessThanOrEqual(AVATAR_SLOTS);
    for (const c of colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(EXTRA_BASE + colors.length).toBeLessThanOrEqual(256);
  });

  it("reduces a palette by merging the closest colours", () => {
    const out = reducePalette(["#000000", "#010101", "#ffffff"], 2);
    expect(out).toHaveLength(2);
    expect(out).toContain("#ffffff");
  });
});

describe("press pen", () => {
  it("gives every canned question to a front-row journalist", () => {
    const asked = new Set(INTERACTIVE.map((j) => j.qa));
    PRESS_QA.forEach((_, i) => expect(asked.has(i)).toBe(true));
    for (const j of INTERACTIVE) {
      expect(j.depth).toBeGreaterThanOrEqual(3);
      expect(j.outlet).not.toBe("");
    }
  });

  it("keeps hit boxes inside the stage and apart between rows", () => {
    for (const j of INTERACTIVE) {
      expect(j.box.x).toBeGreaterThanOrEqual(0);
      expect(j.box.x + j.box.w).toBeLessThanOrEqual(STAGE_COLS);
      expect(j.box.y + j.box.h).toBeLessThanOrEqual(STAGE_ROWS);
      expect(j.box.h).toBeGreaterThan(0);
    }
    const back = INTERACTIVE.filter((j) => j.depth === 3);
    const front = INTERACTIVE.filter((j) => j.depth === 4);
    const frontTop = Math.min(...front.map((j) => j.box.y));
    for (const j of back)
      expect(j.box.y + j.box.h).toBeLessThanOrEqual(frontTop);
  });

  it("raises a hand on hover and when asking", () => {
    const j = INTERACTIVE.find((p) => !p.holdsUp)!;
    expect(armUp(j, CALM)).toBe(false);
    expect(armUp(j, { ...CALM, hover: j.id })).toBe(true);
    expect(armUp(j, { ...CALM, asking: j.id })).toBe(true);
    expect(CROWD.some((p) => p.braille)).toBe(true);
  });
});

describe("raster", () => {
  it("turns pixel pairs into half blocks and dots into braille", () => {
    const r = new Raster(4, 2);
    r.pset(0, 0, 7);
    r.pset(1, 1, 8);
    r.rect(2, 0, 3, 2, 9);
    r.dot(6, 4, 5);
    const g = new AsciiGrid(4, 2);
    r.flush(g);
    expect(g.get(0, 0)).toEqual({ char: "▀", color: 7, bg: 0 });
    expect(g.get(1, 0)).toEqual({ char: "▄", color: 8, bg: 0 });
    expect(g.get(2, 0)).toEqual({ char: "█", color: 9, bg: 0 });
    expect(g.get(3, 1)?.char).toBe(String.fromCharCode(0x2801));
  });

  it("overlays a pixel without losing the other half of a block", () => {
    const g = new AsciiGrid(1, 1);
    g.setCode(0, 0x2588, 3, 0);
    overlayPixel(g, 0, 1, 4);
    expect(g.get(0, 0)).toEqual({ char: "▀", color: 3, bg: 4 });
  });
});

describe("press scene", () => {
  it("draws a full static frame without the avatar loaded", () => {
    const grid = new AsciiGrid(STAGE_COLS, STAGE_ROWS);
    const scene = createPressScene(createPressInput(true), {
      avatar: () => null,
    });
    scene.staticFrame(grid);
    const text = grid.toPlainText();
    expect(text).toContain("SHREYIT SINHA · analytics × sustainability");
    expect(text).toContain(" ON AIR ");
    for (const mic of ["DATA", "ESG", "ML", "TV", "GEO"]) {
      expect(text).toContain(` ${mic} `);
    }
    // The LED wordmark uses the tone block.
    const i = WORDMARK_CELLS.y * STAGE_COLS + WORDMARK_CELLS.x + 3; // S, 2nd LED
    expect(grid.colors[i]).toBe(toneIndex(0, 1));
  });

  it("draws the avatar from frames, turning toward the asker", () => {
    const solid = (r: number) => ({
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(64).map((_, k) => (k % 4 === 3 ? 255 : r)),
    });
    const lut = new PaletteLut(["#000000", "#ffffff"], EXTRA_BASE);
    // Angle frames 0..4: only the rightmost is white.
    const frames = [[0, 0, 0, 0, 255].map(solid)];
    const input = createPressInput(true);
    input.look = 1;
    const scene = createPressScene(input, { avatar: () => ({ frames, lut }) });
    const grid = new AsciiGrid(STAGE_COLS, STAGE_ROWS);
    scene.init(grid);
    scene.update(grid, 1000, 33, { x: 0, y: 0, active: false });
    const mid = 20 * STAGE_COLS + STAGE_COLS / 2;
    expect(grid.colors[mid]).toBe(EXTRA_BASE + 1);
  });

  it("idles the level meter and bounces it while speaking", () => {
    expect(new Set(meterLevels(3, false))).toEqual(new Set([1]));
    const levels = meterLevels(3, true);
    expect(Math.max(...levels)).toBeGreaterThan(1);
  });
});
