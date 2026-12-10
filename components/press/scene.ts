// The press-conference stage as a pure character grid: a giant outlined
// wordmark, the speaker at a desk with labelled mics, and a press pen of
// journalists in perspective rows. No DOM, no React — the server renders the
// resting frame and the client recomposes animated frames from a small state.

import { MIC_LABELS, NAMEPLATE, OUTLETS, PRESS_QA } from "./qa";

export const COLS = 112;
export const ROWS = 49;
/** Columns kept visible on narrow screens (the stage crops to the centre). */
export const NARROW_COLS = 72;
export const CENTER = Math.floor(COLS / 2);

/** Class keys; the renderer maps them to CSS-module class names. */
export type Ink =
  | "word"
  | "wordHot"
  | "hair"
  | "band"
  | "cup"
  | "skin"
  | "eye"
  | "pupil"
  | "shine"
  | "blush"
  | "mouth"
  | "hood"
  | "hand"
  | "desk"
  | "plate"
  | "mic"
  | "micLabel"
  | "crowd"
  | "flash"
  | "confetti";

/** Left→right crowd gradient through the site tones. */
export const TONES = [
  "--tone-teal",
  "--tone-sky",
  "--tone-violet",
  "--tone-rose",
  "--tone-amber",
  "--tone-coral",
] as const;

export interface Cell {
  ch: string;
  ink: Ink | null;
  /** Inline colour (crowd gradient, confetti); overrides the ink colour. */
  color: string | null;
}

export type Grid = Cell[][];

export type Prop = "hand" | "cam" | "phone" | "pad" | "none";

export interface Journalist {
  id: number;
  /** Depth: 0 = back row … 4 = front row. */
  depth: number;
  x: number;
  y: number;
  w: number;
  h: number;
  prop: Prop;
  /** Index into PRESS_QA. */
  qa: number;
  outlet: string;
  /** -1 (left) .. 1 (right), for stereo pan and the speaker's gaze. */
  pan: number;
  /** Real buttons: front rows only. */
  interactive: boolean;
  /** Inline colour for this journalist. */
  color: string;
}

export interface StageState {
  blink: boolean;
  /** 0 = closed/idle, 1..2 = talking frames, 3 = "o" (thinking/wow). */
  mouth: 0 | 1 | 2 | 3;
  /** -1 .. 1: where the speaker looks (selected journalist's pan). */
  look: number;
  /** Applause wave frame: null = not waving. */
  wave: 0 | 1 | null;
  /** Happy closed eyes (applause). */
  happy: boolean;
  /** Journalist currently asking. */
  asking: number | null;
  /** Journalist under the pointer / focus. */
  hover: number | null;
  /** Journalists with a camera flash going off. */
  flashes: readonly number[];
  /** Applause hands-up flutter: per-journalist bit chooses up/down. */
  flutter: number | null;
  /** Confetti particles (applause). */
  confetti: readonly Confetto[];
  /** Wordmark highlight while applauding. */
  wordHot: boolean;
}

export interface Confetto {
  x: number;
  y: number;
  ch: string;
  tone: number;
}

export const RESTING_STATE: StageState = {
  blink: false,
  mouth: 0,
  look: 0,
  wave: null,
  happy: false,
  asking: null,
  hover: null,
  flashes: [],
  flutter: null,
  confetti: [],
  wordHot: false,
};

// ---------------------------------------------------------------------------
// helpers

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Colour along the tone gradient at u ∈ [0,1], faded toward the page bg. */
export function toneAt(u: number, fade = 0): string {
  const span = TONES.length - 1;
  const p = Math.min(Math.max(u, 0), 1) * span;
  const i = Math.min(Math.floor(p), span - 1);
  const t = Math.round((p - i) * 100);
  const a = TONES[i]!;
  const b = TONES[i + 1]!;
  const mixed = `color-mix(in oklab, var(${b}) ${t}%, var(${a}))`;
  if (fade <= 0) return mixed;
  return `color-mix(in oklab, var(--bg) ${Math.round(fade * 100)}%, ${mixed})`;
}

function blank(): Grid {
  return Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => ({ ch: " ", ink: null, color: null })),
  );
}

function put(
  g: Grid,
  x: number,
  y: number,
  ch: string,
  ink: Ink | null,
  color: string | null = null,
) {
  const row = g[y];
  if (!row || x < 0 || x >= COLS) return;
  row[x] = { ch, ink, color };
}

/** Writes text; spaces are transparent unless `opaque`. */
function text(
  g: Grid,
  x: number,
  y: number,
  s: string,
  ink: Ink | null,
  opts: { opaque?: boolean; color?: string | null } = {},
) {
  const chars = Array.from(s);
  chars.forEach((ch, i) => {
    if (ch === " " && !opts.opaque) return;
    put(g, x + i, y, ch, ink, opts.color ?? null);
  });
}

// ---------------------------------------------------------------------------
// wordmark: SHREYIT as hollow box-drawn letters (marching squares on a bitmap)

// Blocky 6-row bitmaps; square corners read best as ASCII outlines.
const FONT: Record<string, string[]> = {
  S: ["####", "#...", "####", "...#", "...#", "####"],
  H: ["#..#", "#..#", "####", "#..#", "#..#", "#..#"],
  R: ["###.", "#..#", "###.", "#.#.", "#..#", "#..#"],
  E: ["####", "#...", "###.", "#...", "#...", "####"],
  Y: ["#...#", "#...#", ".###.", "..#..", "..#..", "..#.."],
  I: ["###", ".#.", ".#.", ".#.", ".#.", "###"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#.."],
};

export interface Wordmark {
  lines: string[];
  width: number;
}

/**
 * Figlet-style outline of a bitmap word using only `_` and `|`: each pixel is
 * one interior column between edge columns, so letters stay pure ASCII (the
 * site's font subset has no box-drawing glyphs).
 */
export function buildWordmark(word = "SHREYIT"): Wordmark {
  const h = 6;
  const rows: string[] = Array.from({ length: h }, () => "");
  Array.from(word).forEach((letter, i) => {
    const glyph = FONT[letter];
    if (!glyph) return;
    for (let y = 0; y < h; y++) {
      rows[y] += (i > 0 ? "." : "") + (glyph[y] ?? "");
    }
  });
  const pw = (rows[0] ?? "").length;
  const filled = (x: number, y: number) =>
    y >= 0 && y < h && x >= 0 && x < pw && (rows[y] ?? "")[x] === "#";
  const width = pw * 2 + 1;
  const t: string[][] = Array.from({ length: h + 1 }, () =>
    Array.from({ length: width }, () => " "),
  );
  const set = (y: number, x: number, ch: string) => {
    const row = t[y];
    if (row) row[x] = ch;
  };
  const at = (y: number, x: number) => t[y]?.[x] ?? " ";
  for (let y = 0; y < h; y++) {
    for (let X = 0; X <= pw; X++) {
      if (filled(X - 1, y) !== filled(X, y)) set(y + 1, 2 * X, "|");
    }
  }
  for (let Y = 0; Y <= h; Y++) {
    for (let x = 0; x < pw; x++) {
      if (filled(x, Y - 1) !== filled(x, Y)) set(Y, 2 * x + 1, "_");
    }
    for (let X = 0; X <= pw; X++) {
      if (
        at(Y, 2 * X) === " " &&
        at(Y, 2 * X - 1) === "_" &&
        at(Y, 2 * X + 1) === "_"
      ) {
        set(Y, 2 * X, "_");
      }
    }
  }
  return { lines: t.map((r) => r.join("")), width };
}

const WORDMARK = buildWordmark();
export const WORDMARK_TOP = 2;
export const WORDMARK_LEFT = CENTER - Math.floor(WORDMARK.width / 2);
export const WORDMARK_BOX = {
  x: WORDMARK_LEFT,
  y: WORDMARK_TOP,
  w: WORDMARK.width,
  h: WORDMARK.lines.length,
};

function drawWordmark(g: Grid, hot: boolean) {
  WORDMARK.lines.forEach((line, dy) => {
    Array.from(line).forEach((ch, dx) => {
      if (ch === " ") return;
      const u = dx / WORDMARK.width;
      put(
        g,
        WORDMARK_LEFT + dx,
        WORDMARK_TOP + dy,
        ch,
        hot ? "wordHot" : "word",
        toneAt(u, hot ? 0 : 0.3),
      );
    });
  });
}

// ---------------------------------------------------------------------------
// the speaker

// Head art, drawn with its left edge at HEAD_LEFT. `E` marks the eye slots
// and `M` the mouth slot; they are filled per frame.
const HEAD: string[] = [
  "                      ,/",
  "             /\\     //    /\\       /\\",
  "      __    /  \\   //    /  \\     /  \\   __",
  "      \\ `-./    \\//    /    \\   /    \\.-' /",
  "    ___\\  '   '      '     \\_/  '   '    /___",
  "    \\__     ,      ,        ,       ,     __/",
  "       `-.,===========================,.-'",
  "    .-./   /\\    /\\    /\\    /\\    /\\    \\.-.",
  "    |#||  /  \\  /  \\  /  \\  /  \\  /  \\   ||#|",
  "    |#|| /    \\/    \\/    \\/    \\/    \\| ||#|",
  "    |#|| |   EEEEEEE         EEEEEEE   | ||#|",
  "    |#|| |   EEEEEEE         EEEEEEE   | ||#|",
  "    |#||/    EEEEEEE         EEEEEEE    \\||#|",
  "    '-'|     EEEEEEE    <    EEEEEEE     |'-'",
  "        \\     ,,                 ,,     /",
  "         \\            MMMM             /",
  "          '.          MMMM           .'",
  "            '-._                 _.-'",
  "                '--.._______..--'",
];
const HEAD_W = 49;
export const HEAD_TOP = 9;
export const HEAD_LEFT = CENTER - 24;
/** Rows (relative) that lean with the head tilt: hair and band. */
const TILT_ROWS = 7;

// Eye frames, 7×4.
const EYE_OPEN = (look: -1 | 0 | 1): string[] => [
  ".=====.",
  "| ,-. |",
  look < 0 ? "|(O)' |" : look > 0 ? "| '(O)|" : "| (O)'|",
  "'-----'",
];
const EYE_BLINK = ["       ", "       ", ".-----.", "'====='"];
const EYE_HAPPY = ["       ", "  ,-.  ", " /   \\ ", "       "];

const MOUTHS: Record<StageState["mouth"], [string, string]> = {
  0: ["\\__/", "    "],
  1: [".--.", "\\__/"],
  2: [",~~,", "'--'"],
  3: [" () ", "    "],
};

// Torso: hoodie with drawstrings; the desk hides the rest.
const TORSO: string[] = [
  "            |      |            ",
  "     _..--''`\\    /`''--.._     ",
  "   .'  \\      `..'      /  '.   ",
  "  /     \\      ||      /     \\  ",
  " /       \\     ||     /       \\ ",
];
export const TORSO_TOP = HEAD_TOP + HEAD.length;
const TORSO_LEFT = CENTER - 16;

// Waving hand (applause), two frames, drawn right of the head.
const HAND: [string[], string[]] = [
  [" _ _    ", "| | |_  ", "|  ' ,| ", " \\   /  ", "  | |   ", "  | |   "],
  ["  _ _   ", " | | |_ ", " |  ' ,|", "  \\   / ", "  / /   ", " / /    "],
];

const EYE_ROW = 10;
const MOUTH_ROW = 15;

function classifyHead(ch: string, row: number, col: number): Ink {
  if (row < 6) return "hair";
  if (row === 6) return "band";
  const side = col <= 7 || col >= HEAD_W - 8;
  if (side && row <= EYE_ROW + 3) return "cup";
  if (row < EYE_ROW) return "hair";
  if (row <= EYE_ROW + 3 && (col <= 9 || col >= HEAD_W - 10)) return "hair";
  if (ch === ",") return "blush";
  return "skin";
}

function drawHead(g: Grid, s: StageState) {
  const lean = Math.round(s.look * 1.4);
  const lookDir: -1 | 0 | 1 = s.look < -0.25 ? -1 : s.look > 0.25 ? 1 : 0;
  const eye = s.happy ? EYE_HAPPY : s.blink ? EYE_BLINK : EYE_OPEN(lookDir);
  const mouth = MOUTHS[s.mouth];
  HEAD.forEach((line, row) => {
    const shift =
      row < TILT_ROWS ? lean : row < EYE_ROW + 4 ? Math.round(lean / 2) : 0;
    const chars = Array.from(line.padEnd(HEAD_W));
    const first = chars.findIndex((c) => c !== " ");
    const last =
      chars.length - 1 - [...chars].reverse().findIndex((c) => c !== " ");
    let eyeSeen = 0;
    let mouthSeen = 0;
    chars.forEach((ch, col) => {
      const x = HEAD_LEFT + col + shift;
      const y = HEAD_TOP + row;
      if (first < 0 || col < first || col > last) return;
      if (ch === "E") {
        const slot = eyeSeen % 7;
        eyeSeen++;
        const ec = (eye[row - EYE_ROW] ?? "")[slot] ?? " ";
        const ink: Ink =
          ec === "O"
            ? "pupil"
            : ec === "'" && row - EYE_ROW === 2
              ? "shine"
              : "eye";
        put(g, x, y, ec, ink);
        return;
      }
      if (ch === "M") {
        const mc = (mouth[row - MOUTH_ROW] ?? "    ")[mouthSeen] ?? " ";
        mouthSeen++;
        put(g, x, y, mc, "mouth");
        return;
      }
      // Spaces inside the silhouette are opaque (hide the wordmark behind).
      put(g, x, y, ch, ch === " " ? null : classifyHead(ch, row, col));
    });
  });
}

function drawTorso(g: Grid) {
  TORSO.forEach((line, row) => {
    const chars = Array.from(line);
    const first = chars.findIndex((c) => c !== " ");
    const last =
      chars.length - 1 - [...chars].reverse().findIndex((c) => c !== " ");
    chars.forEach((ch, col) => {
      if (col < first || col > last) return;
      put(g, TORSO_LEFT + col, TORSO_TOP + row, ch, ch === " " ? null : "hood");
    });
  });
}

function drawHand(g: Grid, frame: 0 | 1) {
  const art = HAND[frame];
  art.forEach((line, row) => {
    text(g, HEAD_LEFT - 9, HEAD_TOP + 9 + row, line, "hand");
  });
}

// ---------------------------------------------------------------------------
// desk, mics, LIVE bug

export const DESK_TOP = TORSO_TOP + 3;
const DESK_W = 72;
const DESK_LEFT = CENTER - DESK_W / 2;

function drawDesk(g: Grid) {
  const plate = `[ ${NAMEPLATE} ]`;
  text(g, DESK_LEFT, DESK_TOP, "_".repeat(DESK_W), "desk");
  const front = "|" + " ".repeat(DESK_W - 2) + "|";
  text(g, DESK_LEFT, DESK_TOP + 1, front, "desk", { opaque: true });
  text(g, DESK_LEFT, DESK_TOP + 2, front, "desk", { opaque: true });
  text(g, DESK_LEFT, DESK_TOP + 3, "|" + "_".repeat(DESK_W - 2) + "|", "desk");
  const plateX = CENTER - Math.floor(Array.from(plate).length / 2);
  text(g, plateX, DESK_TOP + 1, plate, "plate");
  text(g, DESK_LEFT + 3, DESK_TOP + 2, "· · ·", "desk");
  text(g, DESK_LEFT + DESK_W - 8, DESK_TOP + 2, "· · ·", "desk");
}

const MIC_X = [-31, -21, 16, 23, 31];

function drawMics(g: Grid) {
  MIC_LABELS.forEach((label, i) => {
    const cx = CENTER + (MIC_X[i] ?? 0);
    // The ML mic is short, standing just off the hoodie.
    const top = i === 2 ? DESK_TOP - 2 : DESK_TOP - 4;
    const lx = cx - Math.floor((label.length + 2) / 2);
    text(g, lx, top, `[${label}]`, "micLabel", { opaque: true });
    text(g, cx - 1, top + 1, "(#)", "mic", { opaque: true });
    for (let y = top + 2; y < DESK_TOP; y++) put(g, cx, y, "|", "mic");
  });
}

export function timecode(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** The LIVE bug label (rendered as an HTML overlay above the stage). */
export function bugText(seconds: number): string {
  return `LIVE · PRESS CONFERENCE  ${timecode(seconds)}`;
}

// ---------------------------------------------------------------------------
// the press pen

interface RowSpec {
  depth: number;
  /** Top row of the figures in this row. */
  top: number;
  gap: number;
  fade: number;
  offset: number;
}

const CROWD_TOP = DESK_TOP + 5;
const ROW_SPECS: RowSpec[] = [
  { depth: 0, top: CROWD_TOP, gap: 2, fade: 0.66, offset: 1 },
  { depth: 1, top: CROWD_TOP + 1, gap: 3, fade: 0.52, offset: 0 },
  { depth: 2, top: CROWD_TOP + 3, gap: 4, fade: 0.36, offset: 2 },
  { depth: 3, top: CROWD_TOP + 5, gap: 6, fade: 0.16, offset: 1 },
  { depth: 4, top: CROWD_TOP + 8, gap: 9, fade: 0, offset: 1 },
];

type Pose = "rest" | "up";

/**
 * Figure templates per depth (backs of heads: they face the desk). The first
 * row of depth 3–4 is headroom for raised hands, cameras and phones.
 */
export function figure(depth: number, prop: Prop, pose: Pose): string[] {
  const up = pose === "up";
  switch (depth) {
    case 0:
      return [up ? "Y" : "o"];
    case 1:
      if (prop === "cam") return [up ? "[]" : "o ", up ? "o" : "^"];
      return up ? ["\\o", " ^"] : [" o", " ^"];
    case 2:
      if (prop === "cam") return [up ? "[o]" : " @ ", "/#\\"];
      if (prop === "phone") return [up ? "@[]" : " @ ", up ? "/#/" : "/#\\"];
      return up ? ["\\@ ", " #\\"] : [" @ ", "/#\\"];
    case 3: {
      const head = [" ,-, ", " (#) ", "/###\\"];
      const raised: Partial<Record<Prop, string>> = {
        cam: "[o]  ",
        phone: " []  ",
        pad: " [=] ",
        hand: "\\    ",
      };
      const top = up ? (raised[prop] ?? "\\    ") : "     ";
      if (up && (prop === "hand" || prop === "none")) {
        return [top, " \\-, ", " (#) ", "/###\\"];
      }
      if (up) return [top, " |-, ", " (#) ", "/###\\"];
      return [top, ...head];
    }
    default: {
      const raised: Partial<Record<Prop, string>> = {
        cam: " [o]-  ",
        phone: "  []   ",
        pad: " [=]   ",
      };
      const body = ["  (###)  ", " /     \\ ", "/       \\"];
      if (!up) {
        const held: Partial<Record<Prop, string>> = {
          phone: " /  [] \\",
          pad: " / [=] \\",
          cam: " /  [o]\\",
        };
        return [
          "         ",
          "   ,-,   ",
          body[0]!,
          held[prop] ?? body[1]!,
          body[2]!,
        ];
      }
      const item = raised[prop];
      if (item) return [item, "  |,-,  ", ...body];
      return ["  \\     ", "   \\-,  ", ...body];
    }
  }
}

function figureSize(depth: number): [number, number] {
  return ([
    [1, 1],
    [2, 2],
    [3, 2],
    [5, 4],
    [9, 5],
  ][depth] ?? [1, 1]) as [number, number];
}

export function buildCrowd(): Journalist[] {
  const rand = rng(170);
  const people: Journalist[] = [];
  let qn = 0;
  for (const spec of ROW_SPECS) {
    const [w, h] = figureSize(spec.depth);
    for (let x = spec.offset; x + w <= COLS; x += spec.gap) {
      const jitter = spec.depth === 3 ? Math.round((rand() - 0.5) * 2) : 0;
      const px = Math.min(Math.max(x + jitter, 0), COLS - w);
      const roll = rand();
      const prop: Prop =
        roll < 0.28
          ? "cam"
          : roll < 0.48
            ? "phone"
            : roll < 0.58
              ? "pad"
              : roll < 0.82
                ? "hand"
                : "none";
      const interactive = spec.depth >= 3;
      const u = (px + w / 2) / COLS;
      const fadeJitter = (rand() - 0.5) * 0.12;
      const qa = interactive ? qn % PRESS_QA.length : -1;
      const outlet =
        OUTLETS[(interactive ? qn * 3 : people.length) % OUTLETS.length] ?? "";
      if (interactive) qn++;
      people.push({
        id: people.length,
        depth: spec.depth,
        x: px,
        y: spec.top,
        w,
        h,
        prop,
        qa,
        outlet,
        pan: u * 2 - 1,
        interactive,
        color: toneAt(
          u + (rand() - 0.5) * 0.08,
          Math.max(0, spec.fade + fadeJitter),
        ),
      });
    }
  }
  return people;
}

export const CROWD: readonly Journalist[] = buildCrowd();
export const INTERACTIVE: readonly Journalist[] = CROWD.filter(
  (j) => j.interactive,
);

function drawCrowd(g: Grid, s: StageState) {
  for (const j of CROWD) {
    const asking = s.asking === j.id;
    const hovered = s.hover === j.id;
    const raisedProp = j.prop !== "none";
    let up =
      asking ||
      hovered ||
      (raisedProp && j.prop === "cam" && j.depth <= 2) ||
      (raisedProp && (j.id * 7919) % 5 === 0);
    if (s.flutter !== null) up = ((j.id * 31 + s.flutter) & 3) !== 0;
    const art = figure(j.depth, j.prop, up ? "up" : "rest");
    const color = asking ? "var(--fg)" : j.color;
    art.forEach((line, row) => {
      text(g, j.x, j.y + row, line, asking ? "flash" : "crowd", {
        color,
        // Heads and bodies hide the row behind; the headroom row does not.
        opaque: j.depth >= 3 && row > 0,
      });
    });
    if (s.flashes.includes(j.id)) {
      const fx = j.x + (j.depth >= 4 ? 2 : 1);
      const fy = j.depth >= 3 ? j.y - 1 : j.y - 2;
      text(g, fx - 1, fy, "\\|/", "flash");
      text(g, fx - 2, fy + 1, "-", "flash");
      text(g, fx + 2, fy + 1, "-", "flash");
    }
  }
}

// ---------------------------------------------------------------------------
// confetti

const CONFETTI_GLYPHS = ["*", "+", "·", "o", "x", "°", "~", "'"];
const CONFETTI_COUNT = 54;

/** Confetti at a given step after the applause began: a pure function of time. */
export function confettiAt(seed: number, step: number): Confetto[] {
  const rand = rng(seed);
  const out: Confetto[] = [];
  for (let i = 0; i < CONFETTI_COUNT; i++) {
    const x0 = Math.floor(rand() * COLS);
    const y0 = -Math.floor(rand() * 16);
    const ch =
      CONFETTI_GLYPHS[Math.floor(rand() * CONFETTI_GLYPHS.length)] ?? "*";
    const tone = Math.floor(rand() * TONES.length);
    const phase = rand() * Math.PI * 2;
    const y = y0 + step;
    if (y < 0 || y >= DESK_TOP) continue;
    const x = x0 + Math.round(Math.sin(step * 0.45 + phase) * 1.5);
    out.push({ x, y, ch, tone });
  }
  return out;
}

function drawConfetti(g: Grid, list: readonly Confetto[]) {
  for (const c of list) {
    if (c.y < 0) continue;
    const tone = TONES[c.tone] ?? TONES[0];
    put(g, c.x, c.y, c.ch, "confetti", `var(${tone})`);
  }
}

// ---------------------------------------------------------------------------

export function compose(s: StageState): Grid {
  const g = blank();
  drawWordmark(g, s.wordHot);
  drawHead(g, s);
  drawTorso(g);
  drawMics(g);
  drawDesk(g);
  drawCrowd(g, s);
  if (s.wave !== null) drawHand(g, s.wave);
  drawConfetti(g, s.confetti);
  return g;
}

/** Inks with a background: their spaces must keep the span. */
const BG_INKS: ReadonlySet<Ink> = new Set<Ink>(["plate"]);

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

/** One HTML string per row: runs of equal ink/colour become one span. */
export function gridToHtml(
  g: Grid,
  classes: Partial<Record<Ink, string>>,
): string[] {
  return g.map((row) => {
    let html = "";
    let run = "";
    let ink: Ink | null = null;
    let color: string | null = null;
    const flush = () => {
      if (!run) return;
      if (ink === null && color === null) {
        html += escapeHtml(run);
      } else {
        const cls = ink ? (classes[ink] ?? "") : "";
        const style = color ? ` style="color:${escapeAttr(color)}"` : "";
        html += `<span class="${escapeAttr(cls)}"${style}>${escapeHtml(run)}</span>`;
      }
      run = "";
    };
    for (const cell of row) {
      const keep =
        cell.ch !== " " || (cell.ink !== null && BG_INKS.has(cell.ink));
      const cellInk = keep ? cell.ink : null;
      const cellColor = keep ? cell.color : null;
      if (cellInk !== ink || cellColor !== color) {
        flush();
        ink = cellInk;
        color = cellColor;
      }
      run += cell.ch;
    }
    flush();
    return html;
  });
}

export function gridToText(g: Grid): string {
  return g
    .map((row) =>
      row
        .map((c) => c.ch)
        .join("")
        .trimEnd(),
    )
    .join("\n");
}
