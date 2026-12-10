import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import aurora, { Sim } from "./aurora";
import { defaultParams } from "./types";

const checkIndices = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + aurora.colors.length;
  const ok = (c: number) => c === 0 || (c >= EXTRA_BASE && c < hi);
  for (let i = 0; i < grid.chars.length; i += 1) {
    expect(ok(grid.colors[i]!)).toBe(true);
    expect(ok(grid.bgs[i]!)).toBe(true);
  }
};

const finite = (s: Sim) => {
  for (const a of [
    s.snow,
    s.ledge,
    s.fx,
    s.fy,
    s.fvx,
    s.fvy,
    s.sx,
    s.sy,
    s.svx,
    s.svy,
  ]) {
    for (let i = 0; i < a.length; i += 1) {
      if (!Number.isFinite(a[i]!)) return false;
    }
  }
  return Number.isFinite(s.t) && Number.isFinite(s.at);
};

describe("aurora scene", () => {
  it("has a valid palette and params", () => {
    expect(aurora.id).toBe("aurora");
    expect(aurora.colors.length).toBeLessThanOrEqual(80);
    expect(aurora.params.length).toBeGreaterThanOrEqual(3);
    expect(aurora.params.length).toBeLessThanOrEqual(4);
  });

  it("staticFrame is deterministic", () => {
    const a = new AsciiGrid(132, 40);
    const b = new AsciiGrid(132, 40);
    aurora.create(defaultParams(aurora)).staticFrame(a);
    aurora.create(defaultParams(aurora)).staticFrame(b);
    expect(Array.from(a.chars)).toEqual(Array.from(b.chars));
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.bgs)).toEqual(Array.from(b.bgs));
    checkIndices(a);
  });

  for (const [cols, rows] of [
    [132, 40],
    [64, 28],
    [160, 48],
  ] as const) {
    it(`runs 600 frames with pointer at ${cols}x${rows}`, () => {
      const grid = new AsciiGrid(cols, rows);
      const scene = aurora.create(defaultParams(aurora));
      scene.init(grid);
      const p: PointerInput = { x: 0, y: 0, active: false };
      for (let f = 0; f < 600; f += 1) {
        p.active = f > 100 && f < 450;
        p.down = f > 200 && f < 320;
        p.x = (f * 0.37) % cols;
        p.y = rows * 0.5 + Math.sin(f * 0.05) * rows * 0.3;
        scene.update(grid, f * 33, 33, p);
      }
      checkIndices(grid);
      const s2 = aurora.create(defaultParams(aurora));
      const g2 = new AsciiGrid(cols, rows);
      s2.staticFrame(g2);
      checkIndices(g2);
    });
  }

  it("stays finite and bounded at slider extremes", () => {
    for (const params of [
      { snowfall: 3, wind: 3, aurora: 2, repose: 15 },
      { snowfall: 0, wind: -3, aurora: 0, repose: 60 },
      { snowfall: 3, wind: -3, aurora: 2, repose: 60 },
    ]) {
      const s = new Sim(132, 40, 3);
      const ptr: PointerInput = { x: 40, y: 30, active: true, down: true };
      for (let k = 0; k < 900; k += 1) {
        ptr.x = 10 + ((k * 0.3) % 110);
        ptr.down = k % 200 < 80;
        s.step(params, ptr);
      }
      expect(finite(s)).toBe(true);
      expect(s.nf).toBeLessThanOrEqual(1600);
      for (let x = 0; x < s.W; x += 1) {
        expect(s.snow[x]!).toBeGreaterThanOrEqual(-6.001);
        expect(s.snow[x]!).toBeLessThanOrEqual(60);
      }
      const g = new AsciiGrid(132, 40);
      s.draw(g, params);
      checkIndices(g);
    }
  });

  it("snow slumps to the angle of repose", () => {
    const s = new Sim(132, 40, 5);
    const params = { snowfall: 0, wind: 0, aurora: 1, repose: 30 };
    s.snow[40] = 40; // a tall spike of snow
    for (let k = 0; k < 600; k += 1) s.step(params, null);
    const tan = Math.tan((30 * Math.PI) / 180);
    let steep = 0;
    for (let x = 30; x < 50; x += 1) {
      steep = Math.max(steep, Math.abs(s.surf(x + 1) - s.surf(x)));
    }
    expect(steep).toBeLessThan(tan + 0.15);
  });

  it("keeps update fast", () => {
    const grid = new AsciiGrid(132, 40);
    const scene = aurora.create(defaultParams(aurora));
    scene.init(grid);
    const p: PointerInput = { x: 60, y: 20, active: true };
    for (let f = 0; f < 60; f += 1) scene.update(grid, f * 33, 33, p);
    const t0 = performance.now();
    for (let f = 0; f < 200; f += 1) scene.update(grid, f * 33, 33, p);
    expect((performance.now() - t0) / 200).toBeLessThan(6);
  });
});
