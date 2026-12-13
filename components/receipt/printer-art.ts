/**
 * The inkjet as pixel art: a grid of square "half-block" pixels, turned into
 * one SVG path per ink so it draws the same whatever font the page has (the
 * site font is subset to Latin; block glyphs fall back at other widths).
 *
 * The moving parts (print-head carriage, status LED, LCD readouts, the top
 * sheet in the tray) are separate layers so CSS can animate them.
 *
 * Geometry: ART_W pixels span the printer's 46 columns, so one pixel is half
 * a column and the output slot (SLOT_X0..SLOT_X1) is the 40 columns the
 * paper leaves through, 3 columns in from the left.
 */

export const ART_W = 92;
export const ART_H = 62;

/** Output slot: the paper feeds out between these x pixels, at SLOT_Y. */
export const SLOT_X0 = 6;
export const SLOT_X1 = 86;
export const SLOT_Y = 52;

/** The carriage rides in the window between these x pixels. */
export const WELL_X0 = 7;
export const WELL_X1 = 85;
export const CARRIAGE_W = 12;
/** How far the carriage travels, in pixels (CSS reads this as --travel). */
export const CARRIAGE_TRAVEL = WELL_X1 - WELL_X0 - CARRIAGE_W - 2;

/** The LCD's inner screen. */
export const LCD = { x: 52, y: 37, w: 35, h: 9 } as const;

export const INKS = [
  "shell",
  "shellHi",
  "shellLo",
  "edge",
  "well",
  "rail",
  "slot",
  "sheet",
  "sheetEdge",
  "brand",
  "key",
  "keyHi",
  "lcd",
  "lcdText",
  "led",
  "cyan",
  "magenta",
  "yellow",
  "black",
] as const;

export type Ink = (typeof INKS)[number];

type Grid = (Ink | null)[][];

export interface Layer {
  /** One path per ink used, in INKS order (later inks paint on top). */
  paths: { ink: Ink; d: string }[];
}

export interface PrinterArt {
  w: number;
  h: number;
  base: Layer;
  /** The sheet on top of the tray stack (it sinks in while printing). */
  feed: Layer;
  /** Drawn at the left end of its travel; CSS slides it right. */
  carriage: Layer;
  led: Layer;
  ready: Layer;
  busy: Layer;
}

/* 3×5 pixel font --------------------------------------------------------- */

const FONT: Record<string, readonly string[]> = {
  A: ["010", "101", "111", "101", "101"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  G: ["011", "100", "101", "101", "011"],
  I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  N: ["110", "101", "101", "101", "101"],
  P: ["110", "101", "110", "100", "100"],
  R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  Y: ["101", "101", "010", "010", "010"],
  "2": ["110", "001", "010", "100", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "0": ["010", "101", "101", "101", "010"],
  "·": ["000", "000", "010", "000", "000"],
  " ": ["000", "000", "000", "000", "000"],
};

/** Width in pixels of `text` in the 3×5 font (1px between letters). */
export function textWidth(text: string): number {
  return text.length === 0 ? 0 : text.length * 4 - 1;
}

/* Drawing ---------------------------------------------------------------- */

function makeGrid(): Grid {
  return Array.from({ length: ART_H }, () =>
    Array<Ink | null>(ART_W).fill(null),
  );
}

function rect(g: Grid, x: number, y: number, w: number, h: number, ink: Ink) {
  for (let r = Math.max(0, y); r < Math.min(ART_H, y + h); r++) {
    const row = g[r];
    if (!row) continue;
    for (let c = Math.max(0, x); c < Math.min(ART_W, x + w); c++) row[c] = ink;
  }
}

function text(g: Grid, x: number, y: number, s: string, ink: Ink) {
  [...s].forEach((ch, i) => {
    const glyph = FONT[ch] ?? FONT[" "] ?? [];
    glyph.forEach((bits, r) => {
      [...bits].forEach((bit, c) => {
        if (bit === "1") rect(g, x + i * 4 + c, y + r, 1, 1, ink);
      });
    });
  });
}

/** Horizontal runs merged into one path per ink. */
export function toLayer(g: Grid): Layer {
  const d = new Map<Ink, string>();
  g.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ink = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ink) end++;
      if (ink)
        d.set(ink, `${d.get(ink) ?? ""}M${x} ${y}h${end - x}v1h${x - end}z`);
      x = end;
    }
  });
  return {
    paths: INKS.flatMap((ink) => {
      const path = d.get(ink);
      return path ? [{ ink, d: path }] : [];
    }),
  };
}

/* The printer ------------------------------------------------------------ */

function drawBase(): Grid {
  const g = makeGrid();

  // Rear paper tray: a tilted back plate with a stack of sheets standing in it.
  rect(g, 17, 6, 58, 14, "shellLo");
  rect(g, 18, 5, 56, 1, "shellLo");
  rect(g, 19, 4, 54, 1, "edge");
  rect(g, 23, 1, 46, 15, "sheet");
  // Stack lines: the sheets behind peek out a pixel at a time.
  rect(g, 22, 3, 48, 1, "sheetEdge");
  rect(g, 21, 5, 50, 1, "sheet");
  rect(g, 21, 6, 50, 1, "sheetEdge");
  rect(g, 20, 8, 52, 1, "sheet");
  rect(g, 20, 9, 52, 1, "sheetEdge");
  rect(g, 21, 7, 50, 1, "sheet");
  rect(g, 20, 10, 52, 6, "sheet");
  // Paper guides either side of the stack.
  rect(g, 18, 9, 2, 8, "edge");
  rect(g, 72, 9, 2, 8, "edge");

  // Body: rounded top corners, lighter lid, darker base.
  rect(g, 3, 16, 86, 1, "shellHi");
  rect(g, 1, 17, 90, 1, "shellHi");
  rect(g, 0, 18, 92, 2, "shellHi");
  rect(g, 0, 20, 92, 37, "shell");
  rect(g, 1, 57, 90, 1, "shellLo");
  rect(g, 3, 58, 86, 1, "shellLo");
  // Left-edge highlight, right-edge shade.
  rect(g, 0, 20, 1, 37, "shellHi");
  rect(g, 91, 20, 1, 37, "shellLo");

  // Lid window over the carriage: dark well, belt, rail.
  rect(g, WELL_X0 - 1, 21, WELL_X1 - WELL_X0 + 2, 1, "edge");
  rect(g, WELL_X0, 22, WELL_X1 - WELL_X0, 10, "well");
  rect(g, WELL_X0 + 1, 24, WELL_X1 - WELL_X0 - 2, 1, "shellLo");
  rect(g, WELL_X0, 29, WELL_X1 - WELL_X0, 1, "rail");
  rect(g, WELL_X0 - 1, 32, WELL_X1 - WELL_X0 + 2, 1, "shellHi");

  // Seam under the lid.
  rect(g, 2, 34, 88, 1, "shellLo");

  // Control panel: brand, three keys, power key with its LED, the LCD.
  text(g, 6, 38, "SS INKJET", "brand");
  for (const x of [6, 13, 20]) {
    rect(g, x, 46, 5, 2, "key");
    rect(g, x, 46, 5, 1, "keyHi");
  }
  rect(g, 30, 45, 7, 4, "edge");
  rect(g, 31, 46, 5, 2, "key");
  rect(g, LCD.x - 1, LCD.y - 1, LCD.w + 2, LCD.h + 2, "edge");
  rect(g, LCD.x, LCD.y, LCD.w, LCD.h, "lcd");
  rect(g, LCD.x - 1, LCD.y + LCD.h + 1, LCD.w + 2, 1, "shellHi");

  // Output slot with the tray lip under it.
  rect(g, SLOT_X0 - 1, SLOT_Y - 1, SLOT_X1 - SLOT_X0 + 2, 1, "shellLo");
  rect(g, SLOT_X0, SLOT_Y, SLOT_X1 - SLOT_X0, 2, "slot");
  rect(g, SLOT_X0 - 2, SLOT_Y + 2, SLOT_X1 - SLOT_X0 + 4, 1, "shellHi");

  // Feet.
  rect(g, 5, 59, 9, 2, "edge");
  rect(g, 78, 59, 9, 2, "edge");
  return g;
}

function drawFeed(): Grid {
  const g = makeGrid();
  rect(g, 24, 0, 44, 1, "sheetEdge");
  rect(g, 24, 1, 44, 2, "sheet");
  return g;
}

function drawCarriage(): Grid {
  const g = makeGrid();
  const x = WELL_X0 + 1;
  rect(g, x, 22, CARRIAGE_W, 9, "shellHi");
  rect(g, x, 30, CARRIAGE_W, 1, "shellLo");
  rect(g, x + 1, 23, CARRIAGE_W - 2, 1, "edge");
  // Four cartridges, two pixels each.
  const inks: Ink[] = ["cyan", "magenta", "yellow", "black"];
  inks.forEach((ink, i) => rect(g, x + 2 + i * 2, 24, 2, 4, ink));
  rect(g, x + 1, 28, CARRIAGE_W - 2, 1, "edge");
  return g;
}

function drawLed(): Grid {
  const g = makeGrid();
  rect(g, 40, 46, 2, 2, "led");
  return g;
}

function drawLcd(label: string): Grid {
  const g = makeGrid();
  const x = LCD.x + Math.floor((LCD.w - textWidth(label)) / 2);
  text(g, x, LCD.y + 2, label, "lcdText");
  return g;
}

export function printerArt(): PrinterArt {
  return {
    w: ART_W,
    h: ART_H,
    base: toLayer(drawBase()),
    feed: toLayer(drawFeed()),
    carriage: toLayer(drawCarriage()),
    led: toLayer(drawLed()),
    ready: toLayer(drawLcd("READY")),
    busy: toLayer(drawLcd("PRINTING")),
  };
}
