import { describe, expect, it } from "vitest";
import {
  CELL_H,
  CELL_W,
  bannerArt,
  hangingIndent,
  isBannerLine,
} from "./layout";
import type { Line } from "./types";

describe("hangingIndent", () => {
  it("hangs bullets at the text after the dash", () => {
    expect(
      hangingIndent([{ text: "  - ", tone: "muted" }, { text: "a point" }]),
    ).toBe(4);
  });

  it("hangs a label + padding + value line under the value", () => {
    const kv: Line = [
      { text: "degree", tone: "key", cmd: "degree" },
      { text: "    " },
      { text: "Bachelor of Science in Analytics and Sustainability Studies" },
    ];
    expect(hangingIndent(kv)).toBe(10);
  });

  it("hangs a label padded inside its own segment", () => {
    expect(
      hangingIndent([
        { text: "github    ", tone: "muted" },
        { text: "https://github.com/x" },
      ]),
    ).toBe(10);
  });

  it("leaves prose and single segments alone", () => {
    expect(hangingIndent([{ text: "just text" }])).toBeNull();
    expect(
      hangingIndent([
        { text: "type ", tone: "muted" },
        { text: "help", cmd: "help" },
      ]),
    ).toBeNull();
    // A label with nothing after it, or one too wide to hang under.
    expect(hangingIndent([{ text: "key" }, { text: "   " }])).toBeNull();
    expect(
      hangingIndent([{ text: "x".repeat(30) }, { text: "  " }, { text: "v" }]),
    ).toBeNull();
  });
});

describe("banner art", () => {
  it("recognises banner lines", () => {
    expect(isBannerLine([{ text: "██╗", tone: "banner" }])).toBe(true);
    expect(isBannerLine([{ text: "██╗" }])).toBe(false);
    expect(isBannerLine([])).toBe(false);
  });

  it("draws one cell per character, blocks as merged runs", () => {
    const art = bannerArt(["██╗ ", "╚═╝"]);
    expect(art.cols).toBe(3);
    expect(art.rows).toBe(2);
    // Two blocks become one 2-cell rectangle.
    expect(art.fill).toBe(`M0 0h${2 * CELL_W}v${CELL_H}h${-2 * CELL_W}z`);
    // ╗ ╚ ═ ╝ each draw two strokes (a double line).
    expect(art.stroke.match(/M/g)).toHaveLength(8);
  });

  it("ignores spaces and unknown glyphs", () => {
    const art = bannerArt(["  x "]);
    expect(art.fill).toBe("");
    expect(art.stroke).toBe("");
    expect(art.cols).toBe(3);
  });
});
