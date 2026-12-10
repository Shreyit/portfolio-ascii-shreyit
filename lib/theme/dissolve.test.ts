import { describe, expect, it } from "vitest";
import {
  AHEAD,
  BEHIND,
  RAMP,
  RAMP_LAST,
  cellNoise,
  cellPhase,
  easeInOut,
  frontRadius,
  maxRadius,
  timeline,
} from "./dissolve";

describe("maxRadius", () => {
  it("reaches the farthest corner", () => {
    expect(maxRadius(0, 0, 300, 400)).toBe(500);
    expect(maxRadius(300, 400, 300, 400)).toBe(500);
    expect(maxRadius(150, 200, 300, 400)).toBe(250);
  });
});

describe("frontRadius", () => {
  const reach = 1000;
  const band = 70;

  it("starts with nothing drawn and ends with every cell behind", () => {
    expect(cellPhase(0, frontRadius(0, reach, band), band)).toBe(AHEAD);
    expect(cellPhase(reach, frontRadius(1, reach, band), band)).toBe(BEHIND);
  });

  it("grows monotonically", () => {
    let last = -Infinity;
    for (let p = 0; p <= 1; p += 0.05) {
      const r = frontRadius(p, reach, band);
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
  });

  it("eases in and out", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(2)).toBe(1);
  });
});

describe("cellPhase", () => {
  const band = 100;

  it("splits cells into ahead, band and behind", () => {
    expect(cellPhase(501, 500, band)).toBe(AHEAD);
    expect(cellPhase(400, 500, band)).toBe(BEHIND);
    expect(cellPhase(0, 500, band)).toBe(BEHIND);
  });

  it("thickens through the ramp from the leading edge inward", () => {
    expect(cellPhase(500, 500, band)).toBe(0);
    expect(RAMP[cellPhase(500, 500, band)]).toBe(" ");
    expect(cellPhase(401, 500, band)).toBe(RAMP_LAST);
    expect(RAMP[RAMP_LAST]).toBe("█");
    let last = -1;
    for (let d = 500; d > 400; d -= 5) {
      const g = cellPhase(d, 500, band);
      expect(g).toBeGreaterThanOrEqual(last);
      expect(g).toBeLessThanOrEqual(RAMP_LAST);
      last = g;
    }
  });
});

describe("timeline", () => {
  it("floods, then clears, switching at the midpoint", () => {
    expect(timeline(0, 700)).toEqual({ phase: 1, progress: 0, done: false });
    expect(timeline(175, 700).phase).toBe(1);
    expect(timeline(175, 700).progress).toBeCloseTo(0.5);
    expect(timeline(350, 700)).toEqual({ phase: 2, progress: 0, done: false });
    expect(timeline(700, 700)).toEqual({ phase: 2, progress: 1, done: true });
    expect(timeline(900, 700).done).toBe(true);
  });
});

describe("cellNoise", () => {
  it("is stable and in [0, 1)", () => {
    for (let c = 0; c < 40; c += 1) {
      for (let r = 0; r < 40; r += 1) {
        const n = cellNoise(c, r);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(1);
        expect(cellNoise(c, r)).toBe(n);
      }
    }
    expect(cellNoise(1, 2)).not.toBe(cellNoise(2, 1));
  });
});
