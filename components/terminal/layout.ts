import type { Line } from "./types";

/** A line drawn as block lettering rather than read as text. */
export function isBannerLine(line: Line): boolean {
  return line.length > 0 && line.every((s) => s.tone === "banner");
}

/** Widest hanging indent, in characters, before a line just wraps plainly. */
const MAX_HANG = 20;

/**
 * Where a line's wrapped text should hang, in characters: the column its
 * value starts at. Bullets ("  - text") hang at 4; label/value lines
 * ("label" + padding + value, or a label segment padded with two or more
 * spaces) hang under the value. Anything else wraps to column 0 (null).
 */
export function hangingIndent(line: Line): number | null {
  const [first, second, ...rest] = line;
  if (!first || !second) return null;
  if (first.text === "  - ") return 4;
  let indent: number | null = null;
  let after = [second, ...rest];
  if (/^\s+$/.test(second.text)) {
    indent = first.text.length + second.text.length;
    after = rest;
  } else if (/\S\s{2,}$/.test(first.text)) {
    indent = first.text.length;
  }
  if (indent === null || indent > MAX_HANG) return null;
  return after.some((s) => s.text.trim()) ? indent : null;
}

// ------------------------------------------------------------- banner art

/** One character cell, in viewBox units: the terminal's ~0.6em × 1.08em. */
export const CELL_W = 10;
export const CELL_H = 18;
/** Half the gap between the two strokes of a double box-drawing line. */
const D = 2.5;
export const BANNER_STROKE = 1.3;

export interface BannerArt {
  cols: number;
  rows: number;
  /** Filled cells (█), merged into horizontal runs: one path, no seams. */
  fill: string;
  /** Box-drawing outlines (the shadow), as one stroked path. */
  stroke: string;
}

const n = (v: number) => String(Math.round(v * 100) / 100);

/** Stroke path for one box-drawing glyph in the cell at (x, y), or "". */
function boxPath(ch: string, x: number, y: number): string {
  const L = n(x);
  const R = n(x + CELL_W);
  const T = n(y);
  const B = n(y + CELL_H);
  const cx = x + CELL_W / 2;
  const cy = y + CELL_H / 2;
  const [xa, xb, ya, yb] = [n(cx - D), n(cx + D), n(cy - D), n(cy + D)];
  const [mx, my] = [n(cx), n(cy)];
  switch (ch) {
    case "═":
      return `M${L} ${ya}H${R}M${L} ${yb}H${R}`;
    case "║":
      return `M${xa} ${T}V${B}M${xb} ${T}V${B}`;
    case "╔":
      return `M${R} ${ya}H${xa}V${B}M${R} ${yb}H${xb}V${B}`;
    case "╗":
      return `M${L} ${ya}H${xb}V${B}M${L} ${yb}H${xa}V${B}`;
    case "╚":
      return `M${xa} ${T}V${yb}H${R}M${xb} ${T}V${ya}H${R}`;
    case "╝":
      return `M${xb} ${T}V${yb}H${L}M${xa} ${T}V${ya}H${L}`;
    case "─":
      return `M${L} ${my}H${R}`;
    case "│":
      return `M${mx} ${T}V${B}`;
    case "┌":
      return `M${R} ${my}H${mx}V${B}`;
    case "┐":
      return `M${L} ${my}H${mx}V${B}`;
    case "└":
      return `M${mx} ${T}V${my}H${R}`;
    case "┘":
      return `M${mx} ${T}V${my}H${L}`;
    default:
      return "";
  }
}

/**
 * Turns figlet rows (full blocks and box-drawing lines) into vector art,
 * one cell per character, so the lettering is exact whatever font the
 * page has: the site's subset font lacks these glyphs, and fallbacks draw
 * them at other widths.
 */
export function bannerArt(rows: readonly string[]): BannerArt {
  const grid = rows.map((r) => Array.from(r.replace(/\s+$/, "")));
  const cols = Math.max(0, ...grid.map((r) => r.length));
  let fill = "";
  let stroke = "";
  grid.forEach((cells, r) => {
    const y = r * CELL_H;
    let run = -1;
    const flush = (end: number) => {
      if (run < 0) return;
      fill += `M${n(run * CELL_W)} ${n(y)}h${n((end - run) * CELL_W)}v${CELL_H}h${n((run - end) * CELL_W)}z`;
      run = -1;
    };
    cells.forEach((ch, c) => {
      if (ch === "█") {
        if (run < 0) run = c;
        return;
      }
      flush(c);
      stroke += boxPath(ch, c * CELL_W, y);
    });
    flush(cells.length);
  });
  return { cols, rows: grid.length, fill, stroke };
}
