import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import pond, { Pond } from "./pond";
import { defaultParams } from "./types";

const checkIndices = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + pond.colors.length;
  const ok = (c: number) => c === 0 || (c >= EXTRA_BASE && c < hi);
  for (let i = 0; i < grid.chars.length; i += 1) {
    expect(ok(grid.colors[i]!)).toBe(true);
    expect(ok(grid.bgs[i]!)).toBe(true);
  }
};

const finite = (p: Pond) => {
  for (const a of [
    p.h,
    p.v,
    p.mist,
    p.px,
    p.py,
    p.pvx,
    p.pvy,
    p.fx,
    p.fy,
    p.fh,
  ]) {
    for (let i = 0; i < a.length; i += 1) {
      if (!Number.isFinite(a[i]!)) return false;
    }
  }
  return (
    Number.isFinite(p.kx) && Number.isFinite(p.ky) && Number.isFinite(p.kvy)
  );
};

const maxAbsH = (p: Pond) => {
  let m = 0;
  for (let k = 0; k < p.cells.length; k += 1)
    m = Math.max(m, Math.abs(p.h[p.cells[k]!]!));
  return m;
};

describe("pond scene", () => {
  it("has a valid palette and params", () => {
    expect(pond.id).toBe("pond");
    expect(pond.colors.length).toBeLessThanOrEqual(80);
    expect(pond.params.length).toBeGreaterThanOrEqual(3);
    expect(pond.params.length).toBeLessThanOrEqual(4);
  });

  it("staticFrame is deterministic", () => {
    const a = new AsciiGrid(132, 40);
    const b = new AsciiGrid(132, 40);
    pond.create(defaultParams(pond)).staticFrame(a);
    pond.create(defaultParams(pond)).staticFrame(b);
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
    it(`runs 600 frames with the pointer at ${cols}×${rows}`, () => {
      const grid = new AsciiGrid(cols, rows);
      const scene = pond.create(defaultParams(pond));
      scene.init(grid);
      const pointer: PointerInput = { x: 0, y: 0, active: false };
      for (let f = 0; f < 600; f += 1) {
        pointer.active = f > 100 && f < 450;
        pointer.x = cols * (0.3 + 0.5 * ((f % 200) / 200));
        pointer.y = rows * 0.62 + Math.sin(f * 0.1) * 2;
        pointer.down = f % 60 < 4;
        scene.update(grid, f * 33, 33, pointer);
      }
      checkIndices(grid);
      const s = new AsciiGrid(cols, rows);
      scene.staticFrame(s);
      checkIndices(s);
    });
  }

  it("stays finite and bounded at slider extremes", () => {
    const params = { damping: 0.999, speed: 0.9, flow: 1, wind: 1 };
    const p = new Pond(3);
    p.init(132, 40);
    const press: PointerInput = { x: 66, y: 26, active: true, down: false };
    for (let s = 0; s < 1800; s += 1) {
      if (s % 30 === 0) {
        press.down = !press.down;
        p.pointer(press);
      }
      p.step(params);
    }
    expect(finite(p)).toBe(true);
    expect(maxAbsH(p)).toBeLessThanOrEqual(8);
    const q = new Pond(3);
    q.init(64, 28);
    for (let s = 0; s < 600; s += 1)
      q.step({ damping: 0.96, speed: 0.1, flow: 0, wind: 0 });
    expect(finite(q)).toBe(true);
  });

  it("a dropped stone sends out a ring that damping then settles", () => {
    const params = { ...defaultParams(pond), flow: 0, wind: 0 };
    const p = new Pond(5);
    p.init(132, 40);
    for (let s = 0; s < 600; s += 1) p.step(params);
    const calm = maxAbsH(p);
    const x = 132 * 0.55;
    const y = (p.pT + 40 * 0.84) / 2;
    p.pointer({ x, y, active: true, down: true });
    p.step(params);
    expect(maxAbsH(p)).toBeGreaterThan(calm + 2);
    for (let s = 0; s < 900; s += 1) p.step(params);
    expect(maxAbsH(p)).toBeLessThan(0.5);
  });

  it("update stays within the frame budget", () => {
    const grid = new AsciiGrid(132, 40);
    const scene = pond.create(defaultParams(pond));
    scene.init(grid);
    const idle: PointerInput = { x: 0, y: 0, active: false };
    const t0 = performance.now();
    for (let f = 0; f < 200; f += 1) scene.update(grid, f * 33, 33, idle);
    expect((performance.now() - t0) / 200).toBeLessThan(6);
  });
});
