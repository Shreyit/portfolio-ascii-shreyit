import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import reef, { Reef, read } from "./reef";
import { defaultParams } from "./types";

const finite = (a: Float32Array) => a.every((v) => Number.isFinite(v));

function checkIndices(grid: AsciiGrid) {
  const hi = EXTRA_BASE + reef.colors.length;
  for (let i = 0; i < grid.chars.length; i += 1) {
    const c = grid.colors[i]!;
    const b = grid.bgs[i]!;
    expect(c === 0 || (c >= EXTRA_BASE && c < hi)).toBe(true);
    expect(b === 0 || (b >= EXTRA_BASE && b < hi)).toBe(true);
  }
}

describe("reef scene", () => {
  it("has a valid definition", () => {
    expect(reef.id).toBe("reef");
    expect(reef.colors.length).toBeLessThanOrEqual(80);
    expect(reef.params.length).toBeGreaterThanOrEqual(3);
    expect(reef.params.length).toBeLessThanOrEqual(4);
  });

  it.each([
    [132, 40],
    [64, 28],
    [160, 48],
  ])("staticFrame is deterministic at %ix%i", (cols, rows) => {
    const a = new AsciiGrid(cols, rows);
    const b = new AsciiGrid(cols, rows);
    reef.create(defaultParams(reef)).staticFrame(a);
    reef.create(defaultParams(reef)).staticFrame(b);
    expect(Array.from(a.chars)).toEqual(Array.from(b.chars));
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.bgs)).toEqual(Array.from(b.bgs));
    checkIndices(a);
  });

  it.each([
    [132, 40],
    [64, 28],
    [160, 48],
  ])("animates 600 frames with pointer at %ix%i", (cols, rows) => {
    const grid = new AsciiGrid(cols, rows);
    const scene = reef.create(defaultParams(reef));
    scene.init(grid);
    const pointer: PointerInput = { x: 0, y: 0, active: false };
    for (let f = 0; f < 600; f += 1) {
      pointer.active = f > 100 && f < 400;
      pointer.down = f > 200 && f < 300;
      pointer.x = (f * 0.7) % cols;
      pointer.y = rows * 0.5 + Math.sin(f * 0.05) * rows * 0.3;
      scene.update(grid, f * 33, 33, pointer);
    }
    checkIndices(grid);
  });

  it("re-inits when the grid size changes", () => {
    const scene = reef.create(defaultParams(reef));
    const small = new AsciiGrid(64, 28);
    scene.init(small);
    const p: PointerInput = { x: 0, y: 0, active: false };
    scene.update(small, 0, 33, p);
    const big = new AsciiGrid(160, 48);
    expect(() => scene.update(big, 33, 33, p)).not.toThrow();
    checkIndices(big);
  });

  it.each([
    { current: 0, cohesion: 0, speed: 0.2, light: 0 },
    { current: 3, cohesion: 3, speed: 3, light: 2 },
  ])("stays finite at slider extremes %o", (params) => {
    const sim = new Reef(132, 40, 7);
    const p = read(params);
    const ptr: PointerInput = { x: 60, y: 20, active: true, down: true };
    for (let k = 0; k < 1200; k += 1) sim.step(1 / 60, p, ptr);
    expect(finite(sim.fx) && finite(sim.fy) && finite(sim.fvx)).toBe(true);
    expect(finite(sim.kx) && finite(sim.ky)).toBe(true);
    expect(Number.isFinite(sim.jx) && Number.isFinite(sim.jy)).toBe(true);
    const grid = new AsciiGrid(132, 40);
    sim.draw(grid, p);
    checkIndices(grid);
  });

  it("the school flees the pointer", () => {
    const sim = new Reef(132, 40, 3);
    const p = read(defaultParams(reef));
    const idle: PointerInput = { x: 0, y: 0, active: false };
    for (let k = 0; k < 120; k += 1) sim.step(1 / 60, p, idle);
    // park the predator on the school's centre
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < sim.nf; i += 1) {
      cx += sim.fx[i]!;
      cy += sim.fy[i]!;
    }
    cx /= sim.nf;
    cy /= sim.nf;
    const near = () => {
      let n = 0;
      for (let i = 0; i < sim.nf; i += 1) {
        const dx = sim.fx[i]! - cx;
        const dy = sim.fy[i]! - cy;
        if (dx * dx * 0.5 + dy * dy < 36) n += 1;
      }
      return n;
    };
    const before = near();
    const ptr: PointerInput = { x: cx, y: cy / 2, active: true };
    for (let k = 0; k < 60; k += 1) sim.step(1 / 60, p, ptr);
    expect(near()).toBeLessThan(Math.max(1, before));
  });
});
