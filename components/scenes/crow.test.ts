import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import crow, { CrowSim } from "./crow";
import { defaultParams } from "./types";

const inRange = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + crow.colors.length;
  for (let i = 0; i < grid.chars.length; i += 1) {
    const c = grid.colors[i]!;
    const b = grid.bgs[i]!;
    if (c !== 0 && (c < EXTRA_BASE || c >= hi)) return false;
    if (b !== 0 && (b < EXTRA_BASE || b >= hi)) return false;
  }
  return true;
};

const finite = (s: CrowSim) =>
  [s.alt, s.vx, s.vy, s.pitch, s.phase, s.camAlt, s.worldX, s.sx, s.sy].every(
    Number.isFinite,
  ) && [...s.bx, ...s.by, ...s.bvx, ...s.bvy].every(Number.isFinite);

describe("crow scene", () => {
  it("has a small palette and 3-4 params", () => {
    expect(crow.colors.length).toBeLessThanOrEqual(80);
    expect(crow.params.length).toBeGreaterThanOrEqual(3);
    expect(crow.params.length).toBeLessThanOrEqual(4);
  });

  it.each([
    [132, 40],
    [64, 28],
    [160, 48],
  ])("staticFrame is deterministic at %ix%i", (cols, rows) => {
    const a = new AsciiGrid(cols, rows);
    const b = new AsciiGrid(cols, rows);
    crow.create(defaultParams(crow)).staticFrame(a);
    crow.create(defaultParams(crow)).staticFrame(b);
    expect(a.toPlainText()).toBe(b.toPlainText());
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.bgs)).toEqual(Array.from(b.bgs));
    expect(inRange(a)).toBe(true);
  });

  it.each([
    [132, 40],
    [64, 28],
    [160, 48],
  ])("runs 600 frames with pointer at %ix%i", (cols, rows) => {
    const grid = new AsciiGrid(cols, rows);
    const scene = crow.create(defaultParams(crow));
    scene.init(grid);
    const pointer: PointerInput = { x: 0, y: 0, active: false };
    for (let f = 0; f < 600; f += 1) {
      pointer.active = f > 100 && f < 450;
      pointer.x = cols * 0.5;
      pointer.y = rows * (0.5 + 0.45 * Math.sin(f * 0.02));
      pointer.down = f > 200 && f < 260;
      scene.update(grid, f * 33, 33, pointer);
    }
    expect(inRange(grid)).toBe(true);
  });

  it("keeps a finite state at slider extremes", () => {
    for (const wind of [-3, 8]) {
      for (const flap of [0.4, 2]) {
        const p = { ...defaultParams(crow), wind, flap, fog: 2.5, sun: 1 };
        const s = new CrowSim(132, 40, 3);
        const ptr: PointerInput = { x: 60, y: 2, active: true, down: true };
        for (let k = 0; k < 2400; k += 1) {
          ptr.y = k % 600 < 300 ? 2 : 38;
          ptr.down = k % 400 < 120;
          s.step(p, ptr);
        }
        expect(finite(s)).toBe(true);
        expect(Math.abs(s.alt)).toBeLessThan(40);
        const grid = new AsciiGrid(132, 40);
        s.draw(grid, p);
        expect(inRange(grid)).toBe(true);
      }
    }
  });

  it("survives a grid resize between updates", () => {
    const scene = crow.create(defaultParams(crow));
    const a = new AsciiGrid(132, 40);
    scene.init(a);
    scene.update(a, 0, 33, { x: 0, y: 0, active: false });
    const b = new AsciiGrid(64, 28);
    scene.update(b, 33, 33, { x: 0, y: 0, active: false });
    expect(inRange(b)).toBe(true);
  });
});
