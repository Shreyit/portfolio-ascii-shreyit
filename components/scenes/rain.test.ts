import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import rain, { City } from "./rain";
import { defaultParams } from "./types";

const checkIndices = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + rain.colors.length;
  const ok = (c: number) => c === 0 || (c >= EXTRA_BASE && c < hi);
  let bad = 0;
  for (let i = 0; i < grid.chars.length; i += 1) {
    if (!ok(grid.colors[i]!) || !ok(grid.bgs[i]!)) bad += 1;
  }
  expect(bad).toBe(0);
};

describe("rain city scene", () => {
  it("has a valid palette and params", () => {
    expect(rain.id).toBe("rain");
    expect(rain.colors.length).toBeLessThanOrEqual(80);
    expect(rain.params.length).toBeGreaterThanOrEqual(3);
    expect(rain.params.length).toBeLessThanOrEqual(4);
  });

  it("staticFrame is deterministic", () => {
    const a = new AsciiGrid(132, 40);
    const b = new AsciiGrid(132, 40);
    rain.create(defaultParams(rain)).staticFrame(a);
    rain.create(defaultParams(rain)).staticFrame(b);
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
    it(`runs 600 frames at ${cols}x${rows} with pointer, stays finite`, () => {
      const grid = new AsciiGrid(cols, rows);
      const scene = rain.create(defaultParams(rain));
      scene.init(grid);
      const ptr: PointerInput = { x: 0, y: 0, active: false };
      for (let f = 0; f < 600; f += 1) {
        ptr.active = f > 100 && f < 400;
        ptr.x = (f * 0.37) % cols;
        ptr.y = 4 + ((f * 0.11) % (rows - 4));
        ptr.down = f % 90 > 80;
        scene.update(grid, f * 33, 33, ptr);
      }
      checkIndices(grid);
      const s = new AsciiGrid(cols, rows);
      scene.staticFrame(s);
      checkIndices(s);
    });
  }

  it("survives slider extremes and odd dt without NaN", () => {
    const p = defaultParams(rain);
    const city = new City(3);
    city.layout(132, 40);
    city.prefill(p);
    const ptr: PointerInput = { x: 66, y: 10, active: true, down: false };
    const extremes = [
      { rain: 1, wind: 1, lightning: 12, neon: 1.5 },
      { rain: 0, wind: -1, lightning: 0, neon: 0 },
      { rain: 1, wind: -1, lightning: 12, neon: 0 },
    ];
    for (const e of extremes) {
      Object.assign(p, e);
      for (let s = 0; s < 400; s += 1) {
        ptr.down = s % 50 === 0;
        city.step(p, ptr);
      }
      expect(city.finite()).toBe(true);
    }
    const grid = new AsciiGrid(132, 40);
    city.render(grid, p);
    checkIndices(grid);
  });

  it("rain hits the road and ripples it; the umbrella keeps rain off", () => {
    const p = defaultParams(rain);
    const city = new City(5);
    city.layout(132, 40);
    city.prefill(p);
    for (let s = 0; s < 120; s += 1) city.step(p, null);
    let energy = 0;
    for (let i = 0; i < city.h.length; i += 1) energy += Math.abs(city.h[i]!);
    expect(energy).toBeGreaterThan(1);
    // count drops in a box under the umbrella, with and without it
    const under = (c: City) => {
      let n = 0;
      for (let k = 0; k < c.dx.length; k += 1) {
        if (
          c.dOn[k] &&
          Math.abs(c.dx[k]! - 70) < 3 &&
          c.dy[k]! > 8 &&
          c.dy[k]! < 12
        )
          n += 1;
      }
      return n;
    };
    p.wind = 0;
    const a = new City(9);
    const b = new City(9);
    for (const c of [a, b]) {
      c.layout(132, 40);
      c.prefill(p);
    }
    const ptr: PointerInput = { x: 70, y: 7, active: true };
    let wet = 0;
    let dry = 0;
    for (let s = 0; s < 300; s += 1) {
      a.step(p, null);
      b.step(p, ptr);
      if (s > 60) {
        wet += under(a);
        dry += under(b);
      }
    }
    expect(dry).toBeLessThan(wet * 0.25);
  });

  it("update is fast enough", () => {
    const grid = new AsciiGrid(132, 40);
    const scene = rain.create(defaultParams(rain));
    scene.init(grid);
    const ptr: PointerInput = { x: 60, y: 10, active: true };
    for (let f = 0; f < 30; f += 1) scene.update(grid, f * 33, 33, ptr);
    const t0 = performance.now();
    for (let f = 0; f < 300; f += 1) scene.update(grid, f * 33, 33, ptr);
    const ms = (performance.now() - t0) / 300;
    expect(ms).toBeLessThan(3);
  });
});
