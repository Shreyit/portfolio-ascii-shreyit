import { describe, expect, it } from "vitest";
import {
  BPM,
  LATE_GRACE_S,
  LOOP_STEPS,
  arpAt,
  bassAt,
  bassLength,
  beatAt,
  clapAt,
  hatAt,
  hz,
  kickAt,
  stepSeconds,
  stepTime,
  stepsToSchedule,
} from "./groove";

describe("groove timing", () => {
  it("runs sixteenths at 125 bpm", () => {
    expect(BPM).toBe(125);
    expect(stepSeconds()).toBeCloseTo(0.12, 10);
    expect(stepTime(2, 4)).toBeCloseTo(2.48, 10);
    // One bar is 1.92 s.
    expect(stepTime(0, 16)).toBeCloseTo(1.92, 10);
  });

  it("converts context time to beats", () => {
    expect(beatAt(1, 1)).toBe(0);
    expect(beatAt(1, 1.48)).toBeCloseTo(1, 10);
    expect(beatAt(0, 1.92)).toBeCloseTo(4, 10);
    expect(beatAt(1, 0.52)).toBeCloseTo(-1, 10);
  });

  it("schedules each step exactly once across ticks", () => {
    const start = 0.06;
    let next = 0;
    const seen: number[] = [];
    for (let now = 0; now < 4; now += 0.025) {
      const { first, end } = stepsToSchedule(start, next, now, now + 0.12);
      expect(first).toBe(next);
      for (let s = first; s < end; s++) {
        seen.push(s);
        // Placed ahead of the clock, but never beyond the horizon.
        expect(stepTime(start, s)).toBeLessThan(now + 0.12);
        expect(stepTime(start, s)).toBeGreaterThanOrEqual(
          now - LATE_GRACE_S - 1e-9,
        );
      }
      next = end;
    }
    expect(seen).toEqual(Array.from({ length: seen.length }, (_, i) => i));
    expect(seen.length).toBe(Math.ceil((4 - 0.025 + 0.12 - start) / 0.12));
  });

  it("skips a backlog after a stalled timer instead of dumping it", () => {
    const { first, end } = stepsToSchedule(0, 3, 10, 10.12);
    // 10 s in, step 83 (9.96 s) is the oldest still within the grace.
    expect(first).toBe(Math.ceil((10 - LATE_GRACE_S) / 0.12 - 1e-9));
    expect(end - first).toBeLessThanOrEqual(2);
  });

  it("never runs backwards", () => {
    const { first, end } = stepsToSchedule(0, 50, 1, 1.12);
    expect(first).toBe(50);
    expect(end).toBe(50);
  });
});

describe("groove pattern", () => {
  const all = Array.from({ length: LOOP_STEPS }, (_, s) => s);

  it("is four on the floor with offbeat hats", () => {
    const kicks = all.filter(kickAt);
    expect(kicks.length).toBe(LOOP_STEPS / 4 - 1);
    expect(kicks.every((s) => s % 4 === 0)).toBe(true);
    for (const s of all) if (s % 4 === 2) expect(hatAt(s)).not.toBeNull();
    for (const s of all) if (s % 4 === 0) expect(hatAt(s)).toBeNull();
    expect(all.filter(clapAt).every((s) => s % 8 === 4)).toBe(true);
  });

  it("loops seamlessly", () => {
    for (const s of [0, 5, 37, 255]) {
      expect(bassAt(s + LOOP_STEPS)).toBe(bassAt(s));
      expect(arpAt(s + LOOP_STEPS)).toBe(arpAt(s));
      expect(kickAt(s + LOOP_STEPS)).toBe(kickAt(s));
    }
  });

  it("keeps bass and arp in a sane register", () => {
    for (const s of all) {
      const b = bassAt(s);
      if (b >= 0) {
        expect(hz(b)).toBeGreaterThan(40);
        expect(hz(b)).toBeLessThan(250);
        expect(bassLength(s)).toBeGreaterThanOrEqual(1);
        expect(bassLength(s)).toBeLessThanOrEqual(3);
      }
      const a = arpAt(s);
      if (a >= 0) expect(hz(a)).toBeLessThan(2500);
    }
    expect(bassAt(0)).toBe(45);
    // The arpeggio sits out the first four bars.
    expect(all.slice(0, 64).every((s) => arpAt(s) === -1)).toBe(true);
    expect(all.some((s) => arpAt(s) >= 0)).toBe(true);
  });
});
