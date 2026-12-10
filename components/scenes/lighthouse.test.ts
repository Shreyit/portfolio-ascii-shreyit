import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import lighthouse from "./lighthouse";
import { defaultParams } from "./types";

const snapshot = (g: AsciiGrid) =>
  `${Array.from(g.chars).join(",")}|${Array.from(g.colors).join(",")}|${Array.from(g.bgs).join(",")}`;

function checkIndices(g: AsciiGrid) {
  const hi = EXTRA_BASE + lighthouse.colors.length;
  for (let i = 0; i < g.chars.length; i += 1) {
    const c = g.colors[i]!;
    const b = g.bgs[i]!;
    expect(c === 0 || (c >= EXTRA_BASE && c < hi)).toBe(true);
    expect(b === 0 || (b >= EXTRA_BASE && b < hi)).toBe(true);
  }
}

describe("lighthouse scene", () => {
  it("has a small palette and sane params", () => {
    expect(lighthouse.colors.length).toBeLessThanOrEqual(80);
    expect(lighthouse.params.length).toBeGreaterThanOrEqual(3);
    expect(lighthouse.params.length).toBeLessThanOrEqual(4);
  });

  it("staticFrame is deterministic", () => {
    const a = new AsciiGrid(132, 40);
    const b = new AsciiGrid(132, 40);
    lighthouse.create(defaultParams(lighthouse)).staticFrame(a);
    lighthouse.create(defaultParams(lighthouse)).staticFrame(b);
    expect(snapshot(a)).toBe(snapshot(b));
    checkIndices(a);
  });

  for (const [cols, rows] of [
    [132, 40],
    [64, 28],
    [160, 48],
  ] as const) {
    it(`runs 600 frames at ${cols}×${rows} with pointer input`, () => {
      const grid = new AsciiGrid(cols, rows);
      const params = defaultParams(lighthouse);
      const scene = lighthouse.create(params);
      scene.init(grid);
      const pointer: PointerInput = { x: 0, y: 0, active: false };
      for (let f = 0; f < 600; f += 1) {
        pointer.active = f > 100 && f < 400;
        pointer.x = (f * 0.37) % cols;
        pointer.y = rows * 0.6 + (f % 50) * 0.15;
        pointer.down = f % 40 < 8;
        // Sweep sliders through their extremes part of the time.
        if (f === 200) {
          for (const p of lighthouse.params) params[p.key] = p.max;
        }
        if (f === 350) {
          for (const p of lighthouse.params) params[p.key] = p.min;
        }
        scene.update(grid, f * 33, 33, pointer);
      }
      const state = scene as unknown as {
        h: Float32Array;
        v: Float32Array;
        theta: number;
      };
      expect(state.h.every(Number.isFinite)).toBe(true);
      expect(state.v.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(state.theta)).toBe(true);
      checkIndices(grid);
      const static1 = new AsciiGrid(cols, rows);
      lighthouse.create(defaultParams(lighthouse)).staticFrame(static1);
      checkIndices(static1);
    });
  }

  // Dev aid: LIGHTHOUSE_DUMP=frames prints the pixel field as text.
  it.skipIf(!process.env.LIGHTHOUSE_DUMP)("dumps pixels", () => {
    const grid = new AsciiGrid(132, 40);
    const scene = lighthouse.create(defaultParams(lighthouse));
    scene.init(grid);
    const frames = Number(process.env.LIGHTHOUSE_DUMP);
    const pointer: PointerInput = { x: 0, y: 0, active: false };
    for (let f = 0; f < frames; f += 1) scene.update(grid, f * 33, 33, pointer);
    let out = "";
    for (let y = 0; y < grid.rows; y += 1) {
      let t = "";
      let b = "";
      for (let x = 0; x < grid.cols; x += 1) {
        const c = grid.chars[y * grid.cols + x]!;
        t += c === 0x2588 || c === 0x2580 ? "#" : ".";
        b += c === 0x2588 || c === 0x2584 ? "#" : ".";
      }
      out += `${t}\n${b}\n`;
    }
    console.log(out);
  });
});
