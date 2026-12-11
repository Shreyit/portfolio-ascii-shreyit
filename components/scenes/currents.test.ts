import { afterEach, describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import type { PointerInput } from "@/components/ascii/engine/scene";
import currents, { CurrentsSim } from "./currents";
import { defaultParams } from "./types";

const inRange = (grid: AsciiGrid) => {
  const hi = EXTRA_BASE + currents.colors.length;
  for (let i = 0; i < grid.chars.length; i += 1) {
    const c = grid.colors[i]!;
    const b = grid.bgs[i]!;
    if (c !== 0 && (c < EXTRA_BASE || c >= hi)) return false;
    if (b !== 0 && (b < EXTRA_BASE || b >= hi)) return false;
  }
  return true;
};

const finite = (s: CurrentsSim) =>
  [s.t, s.travel, s.bx, s.bvx, s.kickExtra, s.beat].every(Number.isFinite);

const braille = (grid: AsciiGrid) =>
  Array.from(grid.chars).filter((c) => c >= 0x2800 && c <= 0x28ff).length;

afterEach(() => {
  currents.clock!.beat = null;
});

describe("currents scene", () => {
  it("has a small palette and a few params", () => {
    expect(currents.colors.length).toBeLessThanOrEqual(80);
    expect(currents.params.length).toBeGreaterThanOrEqual(3);
  });

  it.each([
    [160, 36],
    [64, 36],
    [132, 40],
  ])("staticFrame is deterministic at %ix%i", (cols, rows) => {
    const a = new AsciiGrid(cols, rows);
    const b = new AsciiGrid(cols, rows);
    currents.create(defaultParams(currents)).staticFrame(a);
    currents.create(defaultParams(currents)).staticFrame(b);
    expect(a.toPlainText()).toBe(b.toPlainText());
    expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
    expect(Array.from(a.bgs)).toEqual(Array.from(b.bgs));
    expect(inRange(a)).toBe(true);
    // A braille field with the HUD on top.
    expect(braille(a)).toBeGreaterThan(cols * rows * 0.2);
    const text = a.toPlainText();
    expect(text).toContain("125 bpm");
    expect(text).toContain("bar 1");
    expect(text).toContain("beat 1");
    // An homage to a look, not a cover: no title text in the art.
    expect(text.toLowerCase()).not.toContain("currents");
  });

  it.each([
    [160, 36],
    [64, 36],
  ])("draws thin lines on black at %ix%i", (cols, rows) => {
    const a = new AsciiGrid(cols, rows);
    currents.create(defaultParams(currents)).staticFrame(a);
    const bits = (c: number) =>
      c >= 0x2800 && c <= 0x28ff
        ? (c - 0x2800).toString(2).split("1").length - 1
        : 0;
    let lit = 0;
    let heavy = 0;
    const hudBg = new Set<number>();
    for (let i = 0; i < a.chars.length; i += 1) {
      const n = bits(a.chars[i]!);
      lit += n;
      if (n >= 6) heavy += 1;
      if (a.bgs[i]) hudBg.add(a.bgs[i]!);
    }
    // Black dominates: well under half the braille dots are lit.
    const share = lit / (a.chars.length * 8);
    expect(share).toBeGreaterThan(0.15);
    expect(share).toBeLessThan(0.4);
    // One-dot lines: almost no cell is filled solid.
    expect(heavy / a.chars.length).toBeLessThan(0.03);
    // No background fills, bar the HUD's one near-black plate.
    expect(hudBg.size).toBeLessThanOrEqual(1);
    // Violet lines, lilac highlights, the ball and the two lines.
    expect(new Set(a.colors).size).toBeGreaterThan(12);
  });

  it("ignores the music clock in the static frame", () => {
    currents.clock!.beat = () => 37.5;
    const a = new AsciiGrid(160, 36);
    currents.create(defaultParams(currents)).staticFrame(a);
    expect(a.toPlainText()).toContain("bar 1");
  });

  it("locks the HUD to the music clock when it plays", () => {
    const grid = new AsciiGrid(160, 36);
    const scene = currents.create(defaultParams(currents));
    scene.init(grid);
    currents.clock!.beat = () => 4 * 6 + 2.1; // bar 7, beat 3
    scene.update(grid, 0, 33, { x: 0, y: 0, active: false });
    expect(grid.toPlainText()).toContain("bar 7  beat 3");
    currents.clock!.beat = () => null;
    scene.update(grid, 33, 33, { x: 0, y: 0, active: false });
    expect(grid.toPlainText()).toMatch(/bar \d+ {2}beat [1-4]/);
  });

  it.each([
    [160, 36],
    [64, 36],
  ])("runs 600 frames with pointer at %ix%i", (cols, rows) => {
    const grid = new AsciiGrid(cols, rows);
    const scene = currents.create(defaultParams(currents));
    scene.init(grid);
    const pointer: PointerInput = { x: 0, y: 0, active: false };
    for (let f = 0; f < 600; f += 1) {
      pointer.active = f > 100 && f < 450;
      pointer.x = cols * (0.5 + 0.5 * Math.sin(f * 0.03));
      pointer.y = rows * 0.5;
      pointer.down = f % 90 < 6;
      scene.update(grid, f * 33, 33, pointer);
    }
    expect(inRange(grid)).toBe(true);
  });

  it("steers toward the pointer and kicks on click", () => {
    const p = defaultParams(currents);
    const s = new CurrentsSim(160, 36);
    const ptr: PointerInput = { x: 150, y: 18, active: true };
    for (let k = 0; k < 240; k += 1) s.step(p, ptr);
    expect(s.bx).toBeGreaterThan(1);
    ptr.x = 10;
    for (let k = 0; k < 240; k += 1) s.step(p, ptr);
    expect(s.bx).toBeLessThan(-1);
    expect(s.kickExtra).toBe(0);
    ptr.down = true;
    s.step(p, ptr);
    expect(s.kickExtra).toBeGreaterThan(0.9);
    // Holding the button is one click, not a stream.
    for (let k = 0; k < 60; k += 1) s.step(p, ptr);
    expect(s.kickExtra).toBeLessThan(0.1);
  });

  it("pulses harder on the downbeat than on other beats", () => {
    const s = new CurrentsSim(160, 36);
    s.beat = 4;
    const down = s.kick();
    s.beat = 5;
    const other = s.kick();
    s.beat = 5.9;
    const late = s.kick();
    expect(down).toBeCloseTo(1.45, 5);
    expect(other).toBeCloseTo(1.25, 5);
    expect(late).toBeLessThan(1.05);
  });

  it("keeps a finite state at slider extremes", () => {
    for (const speed of [0.5, 5]) {
      for (const swell of [0, 2.5]) {
        const p = { ...defaultParams(currents), speed, swell, push: 2 };
        const s = new CurrentsSim(160, 36);
        const ptr: PointerInput = { x: 0, y: 18, active: true, down: false };
        for (let k = 0; k < 2400; k += 1) {
          ptr.x = k % 600 < 300 ? 0 : 160;
          ptr.down = k % 200 < 10;
          s.step(p, ptr);
        }
        s.beat = 3.2;
        expect(finite(s)).toBe(true);
        const grid = new AsciiGrid(160, 36);
        s.draw(grid, p);
        expect(inRange(grid)).toBe(true);
      }
    }
  });

  it("survives a grid resize between updates", () => {
    const scene = currents.create(defaultParams(currents));
    const a = new AsciiGrid(160, 36);
    scene.init(a);
    scene.update(a, 0, 33, { x: 0, y: 0, active: false });
    const b = new AsciiGrid(64, 36);
    scene.update(b, 33, 33, { x: 0, y: 0, active: false });
    expect(inRange(b)).toBe(true);
  });

  it("draws a frame in a few milliseconds at 160×36", () => {
    const grid = new AsciiGrid(160, 36);
    const scene = currents.create(defaultParams(currents));
    scene.init(grid);
    const ptr: PointerInput = { x: 80, y: 18, active: true };
    for (let f = 0; f < 30; f += 1) scene.update(grid, f * 33, 33, ptr);
    const t0 = performance.now();
    for (let f = 0; f < 120; f += 1) scene.update(grid, f * 33, 33, ptr);
    const ms = (performance.now() - t0) / 120;
    // Generous for CI; locally it runs well under 3 ms.
    expect(ms).toBeLessThan(12);
  });
});
