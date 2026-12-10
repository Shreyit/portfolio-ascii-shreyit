import { describe, expect, it } from "vitest";
import { AsciiGrid } from "@/components/ascii/engine/grid";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import { INTERLUDE, SCENES } from "./registry";
import { defaultParams } from "./types";

describe("scenes registry", () => {
  it("has unique ids and well-formed params", () => {
    const ids = SCENES.map((s) => s.def.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { def } of SCENES) {
      expect(def.colors.length).toBeLessThanOrEqual(80);
      expect(def.params.length).toBeGreaterThan(0);
      for (const p of def.params) {
        expect(p.value, `${def.id}.${p.key}`).toBeGreaterThanOrEqual(p.min);
        expect(p.value, `${def.id}.${p.key}`).toBeLessThanOrEqual(p.max);
      }
    }
  });

  for (const { def } of SCENES) {
    for (const size of [INTERLUDE, { cols: 64, rows: INTERLUDE.rows }]) {
      it(`${def.id} renders a stable static frame at ${size.cols}×${size.rows}`, () => {
        const a = new AsciiGrid(size.cols, size.rows);
        const b = new AsciiGrid(size.cols, size.rows);
        def.create(defaultParams(def)).staticFrame(a);
        def.create(defaultParams(def)).staticFrame(b);
        expect(a.toPlainText()).toBe(b.toPlainText());
        expect(Array.from(a.colors)).toEqual(Array.from(b.colors));
        const max = EXTRA_BASE + def.colors.length;
        for (let i = 0; i < a.colors.length; i += 1) {
          const c = a.colors[i]!;
          const bg = a.bgs[i]!;
          expect(c === 0 || (c >= EXTRA_BASE && c < max)).toBe(true);
          expect(bg === 0 || (bg >= EXTRA_BASE && bg < max)).toBe(true);
        }
      });
    }
  }
});
