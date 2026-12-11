import { describe, expect, it } from "vitest";
import { SHELVES, bulbs, wirePath } from "./desk-decor";

describe("desk decor", () => {
  it("strings bulbs along the wall, inside the lights' box", () => {
    const all = bulbs();
    expect(all.length).toBeGreaterThan(20);
    for (const b of all) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(100);
      expect(b.y).toBeGreaterThan(0);
      expect(b.y).toBeLessThan(100);
      expect(b.period).toBeGreaterThan(0);
    }
    // A swag's middle bulb hangs lower than its first.
    expect(all[3]!.y).toBeGreaterThan(all[0]!.y);
  });

  it("draws one wire through all the pins", () => {
    const d = wirePath();
    expect(d.startsWith("M")).toBe(true);
    expect(d.match(/Q/g)).toHaveLength(6);
  });

  it("fills three shelves a side with titled books", () => {
    for (const side of ["left", "right"] as const) {
      expect(SHELVES[side]).toHaveLength(3);
      const books = SHELVES[side]
        .flat()
        .flatMap((i) => (i.kind === "book" ? [i.book] : []));
      expect(books.length).toBeGreaterThan(8);
      for (const b of books) {
        expect(b.title.length).toBeGreaterThan(0);
        expect(b.h).toBeLessThanOrEqual(100);
      }
    }
  });
});
