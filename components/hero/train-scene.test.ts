import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import {
  INK_DARK,
  INK_LIGHT,
  STILL_FILLS,
  TRAIN_COLORS,
  TRAIN_GRID,
  createTrainScene,
  glyphRows,
  nameLayout,
  nameMask,
  nearestColor,
  polesPassed,
  skyRgb,
  speedAt,
  stillPaths,
  swayAt,
  swayPixels,
  wireY,
} from "./train-scene";

const snapshot = (g: AsciiGrid) =>
  `${Array.from(g.chars).join(",")}|${Array.from(g.colors).join(",")}|${Array.from(g.bgs).join(",")}`;

function checkIndices(g: AsciiGrid) {
  const hi = EXTRA_BASE + TRAIN_COLORS.length;
  for (let i = 0; i < g.chars.length; i += 1) {
    const c = g.colors[i]!;
    const b = g.bgs[i]!;
    expect(c === 0 || (c >= EXTRA_BASE && c < hi)).toBe(true);
    expect(b === 0 || (b >= EXTRA_BASE && b < hi)).toBe(true);
  }
}

describe("train scene helpers", () => {
  it("keeps the palette within the renderer's 80 extra colours", () => {
    expect(TRAIN_COLORS.length).toBeGreaterThan(20);
    expect(TRAIN_COLORS.length).toBeLessThanOrEqual(80);
    expect(new Set(TRAIN_COLORS).size).toBe(TRAIN_COLORS.length);
  });

  it("speed wanders between 93 and 99 km/h", () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 600; t += 0.25) {
      const v = speedAt(t);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(93);
    expect(hi).toBeLessThanOrEqual(99);
    expect(hi - lo).toBeGreaterThan(3);
  });

  it("sway rings down after each rail joint and stays small", () => {
    for (let t = 0; t < 120; t += 0.1) {
      expect(Math.abs(swayAt(t))).toBeLessThan(4.5);
      expect([-1, 0, 1]).toContain(swayPixels(swayAt(t)));
    }
    // Late in a kick the ring has decayed to the slow roll.
    const late = Math.abs(swayAt(2.6) - 0.8 * Math.sin(2.6 * 0.7));
    expect(late).toBeLessThan(0.15);
  });

  it("wires sag deepest midway and meet the poles at the arm", () => {
    expect(wireY(10, 6, 0)).toBe(10);
    expect(wireY(10, 6, 1)).toBe(10);
    expect(wireY(10, 6, 0.5)).toBe(16);
    expect(wireY(10, 6, 0.25)).toBeLessThan(wireY(10, 6, 0.5));
    expect(wireY(10, 6, 2)).toBe(10); // clamped
  });

  it("counts poles passed", () => {
    expect(polesPassed(0, 100)).toBe(0);
    expect(polesPassed(99, 100)).toBe(0);
    expect(polesPassed(250, 100)).toBe(2);
    expect(polesPassed(-5, 100)).toBe(0);
  });

  it("has a 5×7 glyph for every letter of the name", () => {
    for (const ch of "SHREYITNA") {
      const rows = glyphRows(ch);
      expect(rows).toHaveLength(7);
      expect(rows.every((r) => r.length === 5)).toBe(true);
      expect(rows.join("")).toContain("#");
    }
    expect(glyphRows("?").join("")).not.toContain("#");
  });

  it("lays the name out large and centred: one line wide, two on phones", () => {
    const wide = TRAIN_GRID.wide;
    const w = nameLayout(wide.cols, wide.rows * 2);
    expect(w.lines).toEqual(["SHREYIT SINHA"]);
    expect(w.scale).toBeGreaterThanOrEqual(2);
    const narrow = TRAIN_GRID.narrow;
    const n = nameLayout(narrow.cols, narrow.rows * 2);
    expect(n.lines).toEqual(["SHREYIT", "SINHA"]);
    expect(n.scale).toBeGreaterThanOrEqual(2);
    for (const [H, layout] of [
      [wide.rows * 2, w],
      [narrow.rows * 2, n],
    ] as const) {
      const [x] = layout.origins[0]!;
      expect(x).toBeGreaterThan(0);
      expect(layout.top % 2).toBe(0); // letters fill whole cells
      // In the sky, above the sun.
      expect(layout.bottom).toBeLessThan(H * 0.5);
    }
  });

  it("masks letters and outlines them", () => {
    const m = nameMask(192, 92);
    const lit = m.filter((v) => v === 1).length;
    const edge = m.filter((v) => v === 2).length;
    expect(lit).toBeGreaterThan(200);
    expect(edge).toBeGreaterThan(lit * 0.5);
  });

  it("paints a dusk sky: lavender top-left, deep blue top-right, warm low", () => {
    const tl = skyRgb(0.02, 0.02, 2);
    const tr = skyRgb(0.98, 0.02, 2);
    const low = skyRgb(0.3, 0.62, 2);
    expect(tl[0] + tl[1] + tl[2]).toBeGreaterThan(tr[0] + tr[1] + tr[2] + 200);
    expect(tr[2]).toBeGreaterThan(tr[0]);
    expect(low[0]).toBeGreaterThan(low[2]);
  });

  it("finds the nearest palette colour", () => {
    TRAIN_COLORS.slice(0, 10).forEach((hex, i) => {
      const n = parseInt(hex.slice(1), 16);
      expect(nearestColor((n >> 16) & 255, (n >> 8) & 255, n & 255)).toBe(i);
    });
    expect(INK_LIGHT).not.toBe(INK_DARK);
  });
});

describe("train scene", () => {
  it("staticFrame is deterministic and uses two inks", () => {
    for (const { cols, rows } of Object.values(TRAIN_GRID)) {
      const a = new AsciiGrid(cols, rows);
      const b = new AsciiGrid(cols, rows);
      createTrainScene().staticFrame(a);
      createTrainScene().staticFrame(b);
      expect(snapshot(a)).toBe(snapshot(b));
      checkIndices(a);
      const inks = new Set(Array.from(a.colors).filter((c) => c !== 0));
      expect([...inks].sort()).toEqual([INK_LIGHT, INK_DARK].sort());
      expect(a.toPlainText().replace(/\s/g, "").length).toBeGreaterThan(500);
    }
  });

  it("stillPaths draws runs for the name and the silhouettes", () => {
    const { cols, rows } = TRAIN_GRID.wide;
    const paths = stillPaths(new AsciiGrid(cols, rows));
    expect(Object.keys(paths).sort()).toEqual([...STILL_FILLS].sort());
    expect(paths.light.length).toBeGreaterThan(500);
    expect(paths.dark.length).toBeGreaterThan(500);
    expect(paths.light).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
    expect(stillPaths(new AsciiGrid(cols, rows))).toEqual(paths);
  });

  for (const { cols, rows } of [
    ...Object.values(TRAIN_GRID),
    { cols: 64, rows: 30 },
  ]) {
    it(`runs 600 frames at ${cols}×${rows} with pointer input`, () => {
      const grid = new AsciiGrid(cols, rows);
      const scene = createTrainScene();
      scene.init(grid);
      const pointer: PointerInput = { x: 0, y: 0, active: false };
      let first = "";
      for (let f = 0; f < 600; f += 1) {
        pointer.active = f > 100 && f < 400;
        pointer.x = (f * 0.37) % cols;
        pointer.y = rows / 2;
        // A long frame now and then (tab switch) is clamped.
        scene.update(grid, f * 33, f === 300 ? 5000 : 33, pointer);
        if (f === 0) first = snapshot(grid);
      }
      checkIndices(grid);
      expect(snapshot(grid)).not.toBe(first);
      const r = scene.readout();
      expect(r.speed).toBeGreaterThanOrEqual(93);
      expect(r.speed).toBeLessThanOrEqual(99);
      expect(r.poles).toBeGreaterThan(3);
      expect(Number.isFinite(r.sway)).toBe(true);
      // Every cell is painted: two pixels via ▀, or one colour as a space.
      for (let i = 0; i < grid.chars.length; i += 1) {
        expect(grid.bgs[i]).not.toBe(0);
        expect([32, 0x2580]).toContain(grid.chars[i]);
      }
    });
  }
});
