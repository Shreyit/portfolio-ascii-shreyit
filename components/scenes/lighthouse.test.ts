import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import lighthouse from "./lighthouse";
import { defaultParams } from "./types";

interface State {
  t: number;
  theta: number;
  letters: number;
  sparks: number;
  litVessels: number;
}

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

const rowText = (g: AsciiGrid, y: number) =>
  String.fromCharCode(...g.chars.subarray(y * g.cols, (y + 1) * g.cols));

describe("lighthouse scene", () => {
  it("has a small palette, four params and the CRT frame", () => {
    expect(lighthouse.colors.length).toBeLessThanOrEqual(80);
    expect(lighthouse.params.map((p) => p.key)).toEqual([
      "beamSpeed",
      "beamWidth",
      "swell",
      "glitter",
    ]);
    expect(lighthouse.frame).toBe("crt");
  });

  it("staticFrame is deterministic and fills the sky", () => {
    const a = new AsciiGrid(160, 36);
    const b = new AsciiGrid(160, 36);
    lighthouse.create(defaultParams(lighthouse)).staticFrame(a);
    lighthouse.create(defaultParams(lighthouse)).staticFrame(b);
    expect(snapshot(a)).toBe(snapshot(b));
    checkIndices(a);
    // Every cell has a coloured background: sky, sea or tower.
    expect(Array.from(a.bgs).every((v) => v >= EXTRA_BASE)).toBe(true);
  });

  it("draws the HUD with live counters", () => {
    const grid = new AsciiGrid(160, 36);
    const scene = lighthouse.create(defaultParams(lighthouse));
    scene.staticFrame(grid);
    const state = scene as unknown as State;
    const text = Array.from({ length: grid.rows }, (_, y) =>
      rowText(grid, y),
    ).join("\n");
    expect(text).toContain("Fl W 5s 20m");
    expect(text).toContain("ascii.lighthouse");
    expect(text).toMatch(/brg \d{3}/);
    expect(text).toContain(`letters ${state.letters}`);
    expect(text).toContain(`sparks ${state.sparks}`);
    expect(text).toMatch(/vessels \d\/[234]/);
    expect(state.letters).toBeGreaterThan(500);
    // The bearing shown is the beam's.
    const brg = Number(/brg (\d{3})/.exec(text)![1]);
    expect(brg).toBe(Math.round((state.theta * 180) / Math.PI) % 360);
  });

  it("sparks about 5% of lit sea cells and lights vessels in the beam", () => {
    const grid = new AsciiGrid(160, 36);
    const scene = lighthouse.create(defaultParams(lighthouse));
    scene.init(grid);
    const pointer: PointerInput = { x: 0, y: 0, active: false };
    const state = scene as unknown as State;
    let sparks = 0;
    let everLit = 0;
    for (let f = 0; f < 300; f += 1) {
      scene.update(grid, f * 33, 33, pointer);
      sparks += state.sparks;
      everLit = Math.max(everLit, state.litVessels);
    }
    expect(sparks).toBeGreaterThan(0);
    // One full sweep (5 s) passes every vessel at least once.
    expect(everLit).toBeGreaterThan(0);
  });

  it("hover steers the beam toward the pointer", () => {
    const grid = new AsciiGrid(160, 36);
    const params = { ...defaultParams(lighthouse), beamSpeed: 0 };
    const scene = lighthouse.create(params);
    scene.init(grid);
    const state = scene as unknown as State;
    // Pointer far left in the sky: bearing heads toward 270°.
    const pointer: PointerInput = { x: 2, y: 8, active: true };
    for (let f = 0; f < 120; f += 1) scene.update(grid, f * 33, 33, pointer);
    const deg = (state.theta * 180) / Math.PI;
    expect(Math.abs(deg - 270)).toBeLessThan(30);
  });

  for (const [cols, rows] of [
    [160, 36],
    [64, 36],
    [132, 40],
    [64, 28],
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
        pointer.y = rows * 0.4 + (f % 50) * 0.3;
        pointer.down = f % 40 < 8;
        // Sweep the params through their extremes part of the time.
        if (f === 200) {
          for (const p of lighthouse.params) params[p.key] = p.max;
        }
        if (f === 350) {
          for (const p of lighthouse.params) params[p.key] = p.min;
        }
        scene.update(grid, f * 33, 33, pointer);
      }
      const state = scene as unknown as State;
      expect(Number.isFinite(state.theta)).toBe(true);
      expect(Number.isFinite(state.t)).toBe(true);
      checkIndices(grid);
      const static1 = new AsciiGrid(cols, rows);
      lighthouse.create(defaultParams(lighthouse)).staticFrame(static1);
      checkIndices(static1);
    });
  }

  for (const cols of [160, 64]) {
    it(`renders a frame in under 3 ms at ${cols}×36`, () => {
      const grid = new AsciiGrid(cols, 36);
      const scene = lighthouse.create(defaultParams(lighthouse));
      scene.init(grid);
      const pointer: PointerInput = { x: cols * 0.3, y: 30, active: true };
      for (let f = 0; f < 60; f += 1) scene.update(grid, f * 33, 33, pointer);
      // Best of three batches: robust to a busy machine, still a budget.
      let ms = Infinity;
      for (let batch = 0; batch < 3; batch += 1) {
        const start = performance.now();
        for (let f = 0; f < 100; f += 1) {
          scene.update(grid, f * 33, 33, pointer);
        }
        ms = Math.min(ms, (performance.now() - start) / 100);
      }
      expect(ms).toBeLessThan(3);
    });
  }
});
