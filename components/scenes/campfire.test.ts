import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import campfire, { Camp } from "./campfire";
import { defaultParams } from "./types";

const checkIndices = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + campfire.colors.length;
  const ok = (c: number) => c === 0 || (c >= EXTRA_BASE && c < hi);
  for (let i = 0; i < grid.chars.length; i += 1) {
    expect(ok(grid.colors[i]!)).toBe(true);
    expect(ok(grid.bgs[i]!)).toBe(true);
  }
};

const finite = (c: Camp) => {
  for (const a of [
    c.heat,
    c.sx,
    c.sy,
    c.svx,
    c.svy,
    c.st,
    c.mx,
    c.my,
    c.mvx,
    c.mvy,
    c.smoke,
  ]) {
    for (let i = 0; i < a.length; i += 1) {
      if (!Number.isFinite(a[i]!)) return false;
    }
  }
  return Number.isFinite(c.flick) && Number.isFinite(c.gust);
};

/** Flame height as a fraction of the frame: highest pixel row with heat > 0.1, averaged. */
const flameHeight = (
  c: Camp,
  params: Record<string, number>,
  steps: number,
) => {
  const idle: PointerInput = { x: 0, y: 0, active: false };
  let sum = 0;
  for (let s = 0; s < steps; s += 1) {
    c.step(params, idle);
    let top = c.by * 2;
    for (let y = c.yTop; y < c.by * 2; y += 1) {
      let hot = false;
      for (let x = c.x0; x <= c.x1; x += 1) {
        if (c.heat[y * c.pw + x]! > 0.1) {
          hot = true;
          break;
        }
      }
      if (hot) {
        top = y;
        break;
      }
    }
    sum += (c.by * 2 - top) / c.ph;
  }
  return sum / steps;
};

describe("campfire scene", () => {
  it("has a valid palette and params", () => {
    expect(campfire.id).toBe("campfire");
    expect(campfire.colors.length).toBeLessThanOrEqual(80);
    expect(campfire.params.length).toBeGreaterThanOrEqual(3);
    expect(campfire.params.length).toBeLessThanOrEqual(4);
  });

  it("staticFrame is deterministic", () => {
    const a = new AsciiGrid(132, 40);
    const b = new AsciiGrid(132, 40);
    campfire.create(defaultParams(campfire)).staticFrame(a);
    campfire.create(defaultParams(campfire)).staticFrame(b);
    expect(Array.from(a.chars)).toEqual(Array.from(b.chars));
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.bgs)).toEqual(Array.from(b.bgs));
    checkIndices(a);
  });

  it("flames reach about a third of the frame", () => {
    const c = new Camp(7);
    c.init(132, 40);
    const h = flameHeight(c, defaultParams(campfire), 400);
    expect(h).toBeGreaterThan(0.24);
    expect(h).toBeLessThan(0.42);
  });

  for (const [cols, rows] of [
    [132, 40],
    [64, 28],
    [160, 48],
  ] as const) {
    it(`animates 600 frames at ${cols}×${rows} with pointer input`, () => {
      const grid = new AsciiGrid(cols, rows);
      const params = defaultParams(campfire);
      const scene = campfire.create(params);
      scene.init(grid);
      const pointer: PointerInput = { x: 0, y: 0, active: false };
      for (let f = 0; f < 600; f += 1) {
        pointer.active = f > 100 && f < 500;
        pointer.x = (f * 0.7) % cols;
        pointer.y = rows * 0.6;
        pointer.down = f % 150 > 120;
        if (f === 300) params.wind = 1; // slider moves mid-run
        if (f === 400) {
          params.fuel = 1.6;
          params.sparks = 2.5;
          params.buoyancy = 0.2;
        }
        scene.update(grid, f * 33, f === 200 ? 5000 : 33, pointer);
      }
      checkIndices(grid);
    });
  }

  it("stays finite at slider extremes", () => {
    for (const p of [
      { fuel: 0.3, wind: -1, sparks: 0, buoyancy: 0.2 },
      { fuel: 1.6, wind: 1, sparks: 2.5, buoyancy: 2 },
    ]) {
      const c = new Camp(3);
      c.init(132, 40);
      const pointer: PointerInput = { x: 10, y: 20, active: true, down: true };
      for (let s = 0; s < 1200; s += 1) c.step(p, pointer);
      expect(finite(c)).toBe(true);
      const grid = new AsciiGrid(132, 40);
      c.draw(grid);
      checkIndices(grid);
    }
  });

  it("re-inits when the grid size changes and stays under budget", () => {
    const scene = campfire.create(defaultParams(campfire));
    const small = new AsciiGrid(64, 28);
    scene.init(small);
    const grid = new AsciiGrid(132, 40);
    const idle: PointerInput = { x: 0, y: 0, active: false };
    for (let f = 0; f < 30; f += 1) scene.update(grid, f * 33, 33, idle);
    const t0 = performance.now();
    for (let f = 0; f < 300; f += 1) scene.update(grid, f * 33, 33.3, idle);
    const ms = (performance.now() - t0) / 300;
    expect(ms).toBeLessThan(10); // budget is 3 ms; loose for slow CI
    checkIndices(grid);
  });
});
