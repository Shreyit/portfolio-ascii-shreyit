import { describe, expect, it } from "vitest";
import { bandCentring, scrollMusicLevel } from "./scroll-level";

const VH = 900;
const BAND = 480;
/** Level with the band's centre `offset` px below the viewport's centre. */
const at = (offset: number) =>
  scrollMusicLevel(VH / 2 + offset - BAND / 2, BAND, VH);
/** Offset at which the band has just left the viewport entirely. */
const GONE = (VH + BAND) / 2;

describe("scroll music level", () => {
  it("is 1 with the band centred", () => {
    expect(at(0)).toBe(1);
    expect(bandCentring(VH / 2 - BAND / 2, BAND, VH)).toBe(1);
  });

  it("is exactly 0 far away, above and below", () => {
    for (const offset of [GONE, GONE * 1.5, 10_000, -GONE, -10_000]) {
      expect(at(offset)).toBe(0);
    }
  });

  it("reaches 0 before the band has left the viewport", () => {
    // Still a third of the band on screen, already silent.
    const stillVisible = GONE - BAND / 3;
    expect(at(stillVisible)).toBe(0);
    expect(at(-stillVisible)).toBe(0);
  });

  it("holds near full volume while the band is on screen", () => {
    expect(at(0.15 * GONE)).toBeGreaterThan(0.99);
    expect(at(-0.15 * GONE)).toBeGreaterThan(0.99);
  });

  it("rises monotonically as the band approaches the centre", () => {
    let prev = -1;
    for (let offset = GONE * 1.2; offset >= 0; offset -= 5) {
      const level = at(offset);
      expect(level).toBeGreaterThanOrEqual(prev);
      prev = level;
    }
    expect(prev).toBe(1);
  });

  it("is symmetric and steep", () => {
    expect(at(200)).toBeCloseTo(at(-200), 10);
    // The whole 10% → 90% rise happens within under a third of the travel
    // from out-of-view to centred.
    let lo = 0;
    let hi = 0;
    for (let offset = GONE; offset >= 0; offset -= 1) {
      const level = at(offset);
      if (!lo && level >= 0.1) lo = offset;
      if (!hi && level >= 0.9) hi = offset;
    }
    expect(lo - hi).toBeGreaterThan(0);
    expect(lo - hi).toBeLessThan(GONE / 3);
  });

  it("survives degenerate sizes", () => {
    expect(scrollMusicLevel(0, 0, 0)).toBe(0);
    expect(scrollMusicLevel(Number.NaN, 100, 900)).toBe(0);
  });
});
