import { describe, expect, it } from "vitest";
import {
  SCRAMBLE_MAX_DURATION,
  SCRAMBLE_MIN_DURATION,
  SCRAMBLE_RADIUS_PX,
  scrambleDuration,
} from "./scramble-math";

describe("scrambleDuration", () => {
  it("scrambles longest directly under the pointer", () => {
    expect(scrambleDuration(0)).toBe(SCRAMBLE_MAX_DURATION);
  });

  it("settles fastest at the edge of the radius", () => {
    expect(scrambleDuration(SCRAMBLE_RADIUS_PX)).toBe(SCRAMBLE_MIN_DURATION);
  });

  it("interpolates linearly with distance", () => {
    expect(scrambleDuration(SCRAMBLE_RADIUS_PX / 2)).toBeCloseTo(
      (SCRAMBLE_MAX_DURATION + SCRAMBLE_MIN_DURATION) / 2,
    );
  });

  it("clamps beyond the radius and for negative distances", () => {
    expect(scrambleDuration(SCRAMBLE_RADIUS_PX * 4)).toBe(
      SCRAMBLE_MIN_DURATION,
    );
    expect(scrambleDuration(-20)).toBe(SCRAMBLE_MAX_DURATION);
  });

  it("falls back to the minimum for unusable input", () => {
    expect(scrambleDuration(Number.NaN)).toBe(SCRAMBLE_MIN_DURATION);
    expect(scrambleDuration(10, 0)).toBe(SCRAMBLE_MIN_DURATION);
  });
});
