import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import {
  TROPHY_COLOURS,
  TROPHY_COLS,
  TROPHY_ROWS,
  createTrophyScene,
  profile,
} from "./trophy-scene";

describe("trophy scene", () => {
  it("has a cup profile: wide plinth, thin stem, flaring bowl", () => {
    expect(profile(0.02)).toBeGreaterThan(profile(0.3));
    expect(profile(0.95)).toBeGreaterThan(profile(0.5));
  });

  it("draws a stable static frame within its palette", () => {
    const a = new AsciiGrid(TROPHY_COLS, TROPHY_ROWS);
    const b = new AsciiGrid(TROPHY_COLS, TROPHY_ROWS);
    createTrophyScene().staticFrame(a);
    createTrophyScene().staticFrame(b);
    expect(a.toPlainText()).toBe(b.toPlainText());
    expect(a.toPlainText().replace(/\s/g, "").length).toBeGreaterThan(60);
    for (const c of a.colors) {
      expect(
        c === 0 || (c >= EXTRA_BASE && c < EXTRA_BASE + TROPHY_COLOURS.length),
      ).toBe(true);
    }
  });

  it("turns: frames differ over time", () => {
    const g = new AsciiGrid(TROPHY_COLS, TROPHY_ROWS);
    const s = createTrophyScene();
    s.update(g, 0, 16, { x: 0, y: 0, active: false });
    const first = g.toPlainText();
    s.update(g, 1500, 16, { x: 0, y: 0, active: false });
    expect(g.toPlainText()).not.toBe(first);
  });
});
