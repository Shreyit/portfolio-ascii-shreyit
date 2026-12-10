import { describe, expect, it } from "vitest";
import { PRESS_QA } from "./qa";
import {
  COLS,
  CROWD,
  INTERACTIVE,
  RESTING_STATE,
  ROWS,
  WORDMARK_BOX,
  buildWordmark,
  compose,
  confettiAt,
  gridToHtml,
  gridToText,
  timecode,
} from "./scene";
import { answerRows, questionRows, reveal, wrap } from "./bubble";

describe("press stage", () => {
  it("composes a full grid for resting and busy frames", () => {
    const busy = compose({
      ...RESTING_STATE,
      blink: true,
      mouth: 2,
      look: 1,
      wave: 1,
      happy: true,
      asking: INTERACTIVE[0]?.id ?? null,
      hover: INTERACTIVE[1]?.id ?? null,
      flashes: [INTERACTIVE[2]?.id ?? 0],
      flutter: 3,
      confetti: confettiAt(7, 10),
      wordHot: true,
    });
    for (const grid of [compose(RESTING_STATE), busy]) {
      expect(grid).toHaveLength(ROWS);
      for (const row of grid) expect(row).toHaveLength(COLS);
    }
  });

  it("draws the nameplate, mics and the wordmark", () => {
    const text = gridToText(compose(RESTING_STATE));
    expect(text).toContain("SHREYIT SINHA · analytics × sustainability");
    for (const mic of ["[DATA]", "[ESG]", "[ML]", "[TV]", "[GEO]"]) {
      expect(text).toContain(mic);
    }
    expect(WORDMARK_BOX.x).toBeGreaterThanOrEqual(0);
    expect(WORDMARK_BOX.x + WORDMARK_BOX.w).toBeLessThanOrEqual(COLS);
    expect(buildWordmark().lines).toHaveLength(7);
  });

  it("uses only Latin-1 glyphs (the font subset) on a fixed grid", () => {
    const frames = [
      compose(RESTING_STATE),
      compose({
        ...RESTING_STATE,
        blink: true,
        mouth: 3,
        wave: 0,
        happy: true,
        flutter: 1,
        flashes: CROWD.map((j) => j.id),
        hover: INTERACTIVE[0]?.id ?? null,
        confetti: confettiAt(11, 14),
        wordHot: true,
      }),
    ];
    for (const grid of frames) {
      const lines = gridToText(grid).split("\n");
      expect(lines).toHaveLength(ROWS);
      for (const row of grid) {
        const line = row.map((c) => c.ch).join("");
        expect(line).toMatch(/^[\u0000-\u00ff]*$/);
        expect(Array.from(line)).toHaveLength(COLS);
        for (const cell of row) expect(cell.ch).toHaveLength(1);
      }
    }
    for (const line of buildWordmark().lines) {
      expect(line).toMatch(/^[ _|]*$/);
    }
  });

  it("is deterministic (server and client agree)", () => {
    expect(gridToText(compose(RESTING_STATE))).toBe(
      gridToText(compose(RESTING_STATE)),
    );
  });

  it("seats a perspective crowd inside the grid", () => {
    expect(CROWD.length).toBeGreaterThan(120);
    for (const j of CROWD) {
      expect(j.x).toBeGreaterThanOrEqual(0);
      expect(j.x + j.w).toBeLessThanOrEqual(COLS);
      expect(j.y + j.h).toBeLessThanOrEqual(ROWS);
    }
    const depths = new Set(CROWD.map((j) => j.depth));
    expect(depths.size).toBeGreaterThanOrEqual(4);
  });

  it("maps every front-row journalist to a canned question", () => {
    expect(INTERACTIVE.length).toBeGreaterThanOrEqual(PRESS_QA.length);
    for (const j of INTERACTIVE) {
      expect(PRESS_QA[j.qa]).toBeDefined();
      expect(j.outlet).not.toBe("");
    }
    const covered = new Set(INTERACTIVE.map((j) => j.qa));
    expect(covered.size).toBe(PRESS_QA.length);
  });

  it("escapes HTML in the rendered rows", () => {
    const rows = gridToHtml(compose(RESTING_STATE), {});
    expect(rows.join("")).not.toMatch(/<(?!\/?span)/);
  });

  it("formats the LIVE timecode", () => {
    expect(timecode(0)).toBe("00:00:00");
    expect(timecode(43.9)).toBe("00:00:43");
    expect(timecode(3_725)).toBe("01:02:05");
  });
});

describe("speech bubbles", () => {
  it("wraps text to the width without losing words", () => {
    const text = "It's a two-stage LightGBM pipeline that predicts taxi fares.";
    const lines = wrap(text, 16);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(16);
    expect(lines.join(" ")).toBe(text);
  });

  it("reveals characters progressively across lines", () => {
    const lines = ["hello", "world"];
    expect(reveal(lines, 0)).toEqual(["", ""]);
    expect(reveal(lines, 7)).toEqual(["hello", "wo"]);
    expect(reveal(lines, 99)).toEqual(lines);
  });

  it("folds model punctuation to Latin-1", () => {
    expect(wrap("It’s “great” — really…", 40)).toEqual([
      'It\'s "great" - really...',
    ]);
    expect(wrap("emoji 🎉 gone", 40)).toEqual(["emoji gone"]);
  });

  it("draws boxes of equal width", () => {
    for (const rows of [
      questionRows("DATA DESK asks:", ["Who are you?"], 20),
      answerRows("SHREYIT:", ["Hi."], 20),
    ]) {
      const widths = rows
        .filter((r) => r.text)
        .map((r) => (r.pre + r.text + r.post).length);
      expect(new Set(widths).size).toBe(1);
    }
  });
});
