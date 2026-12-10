// The press pen for the canvas stage: rows of journalists seen from behind,
// in perspective. Back rows are small, dim braille; front rows are larger
// block-pixel silhouettes with hair, caps, headphones, raised hands,
// cameras, phones and notebooks, tinted left → right along the site tones.
// Pure: layout is deterministic and drawing writes into a Raster.
import { OUTLETS, PRESS_QA } from "./qa";
import { Raster } from "./raster";
import { ink, TONE_COUNT, toneIndex } from "./stage-palette";
import { CROWD_TOP, STAGE_COLS, STAGE_ROWS, type Box } from "./stage-layout";

export type Hair =
  "short" | "curly" | "long" | "bun" | "cap" | "beanie" | "headphones" | "bald";
export type Prop = "hand" | "cam" | "phone" | "pad" | "none";

export interface Journalist {
  id: number;
  /** 0 = back row … 4 = front row. */
  depth: number;
  /** Drawn in braille dots (back rows) or block pixels (front rows). */
  braille: boolean;
  /** Head centre, in the layer's pixels. */
  cx: number;
  cy: number;
  /** Head radius, in the layer's pixels. */
  r: number;
  /** Tone 0..TONE_COUNT-1 and brightness level (0 = brightest). */
  tone: number;
  level: number;
  hair: Hair;
  /** Hair colour: a fixed ink, or a dim tone. */
  hairInk: "hairDark" | "hairBrown" | "micLight" | "tone";
  prop: Prop;
  /** Holds the prop up even at rest (photographers, phone filmers). */
  holdsUp: boolean;
  /** Which arm is raised: -1 left, 1 right. */
  side: -1 | 1;
  /** -1 (left) .. 1 (right), for stereo pan and the speaker's gaze. */
  pan: number;
  interactive: boolean;
  /** Index into PRESS_QA (-1 for the back rows). */
  qa: number;
  outlet: string;
  /** Hit box in cells (interactive journalists). */
  box: Box;
}

interface RowSpec {
  depth: number;
  braille: boolean;
  /** Head centre row (in cells). */
  row: number;
  /** Head radius in the layer's pixels. */
  r: number;
  /** Spacing between people, in columns. */
  step: number;
  offset: number;
  level: number;
}

const ROW_SPECS: readonly RowSpec[] = [
  {
    depth: 0,
    braille: true,
    row: CROWD_TOP + 1.2,
    r: 2.8,
    step: 5,
    offset: 1.5,
    level: 3,
  },
  {
    depth: 1,
    braille: true,
    row: CROWD_TOP + 4.6,
    r: 4,
    step: 7.2,
    offset: 4.5,
    level: 2,
  },
  {
    depth: 2,
    braille: false,
    row: CROWD_TOP + 8.6,
    r: 2.6,
    step: 10.5,
    offset: 3,
    level: 2,
  },
  {
    depth: 3,
    braille: false,
    row: CROWD_TOP + 14.2,
    r: 3.9,
    step: 15.9,
    offset: 7,
    level: 1,
  },
  {
    depth: 4,
    braille: false,
    row: CROWD_TOP + 23.2,
    r: 5.5,
    step: 23.4,
    offset: 13.5,
    level: 1,
  },
];

const FRONT_SPEC = ROW_SPECS[ROW_SPECS.length - 1]!;
/** Top row of the front row's heads (where the row behind stops). */
const FRONT_HEAD_ROW = Math.floor(
  FRONT_SPEC.row - (FRONT_SPEC.r * 1.08 * 1.3) / 2,
);

const HAIRS: readonly Hair[] = [
  "short",
  "curly",
  "long",
  "bun",
  "cap",
  "beanie",
  "headphones",
  "short",
  "bald",
  "curly",
];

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

/** Pixels per cell, horizontally and vertically, for a layer. */
function scale(braille: boolean): { sx: number; sy: number } {
  return braille ? { sx: 2, sy: 4 } : { sx: 1, sy: 2 };
}

export function buildCrowd(): Journalist[] {
  const rand = rng(1207);
  const people: Journalist[] = [];
  for (const spec of ROW_SPECS) {
    const { sx, sy } = scale(spec.braille);
    for (let x = spec.offset; x < STAGE_COLS + 1; x += spec.step) {
      const jitter = (rand() - 0.5) * spec.step * 0.25;
      const col = Math.min(STAGE_COLS - 1, Math.max(0.5, x + jitter));
      const u = col / STAGE_COLS;
      const roll = rand();
      const prop: Prop =
        roll < 0.26
          ? "cam"
          : roll < 0.46
            ? "phone"
            : roll < 0.6
              ? "pad"
              : roll < 0.84
                ? "hand"
                : "none";
      const hairRoll = rand();
      const hair = HAIRS[Math.floor(rand() * HAIRS.length)] ?? "short";
      const interactive = spec.depth >= 3;
      const r = spec.r * (0.92 + rand() * 0.16);
      const cx = col * sx;
      const cy = spec.row * sy + (rand() - 0.5) * sy * 0.5;
      // Hit box: head and shoulders, plus headroom for a raised hand.
      const rCells = r / sx;
      // The front row's boxes start at the head, so they never cover the
      // row behind; that row's boxes stop where the front heads begin.
      const front = spec.depth === 4;
      const box: Box = {
        x: Math.round(col - rCells * 2.4),
        y: Math.max(0, Math.floor((cy - r * (front ? 1.3 : 3.2)) / sy)),
        w: Math.round(rCells * 4.8),
        h: 0,
      };
      const bottom = front ? STAGE_ROWS : FRONT_HEAD_ROW;
      box.h = Math.min(bottom, Math.ceil((cy + r * 3.4) / sy)) - box.y;
      // Keep hit boxes inside the stage (an overflowing button would let
      // focus scroll the cropped stage sideways).
      box.x = Math.max(0, box.x);
      box.w = Math.min(STAGE_COLS - box.x, box.w);
      people.push({
        id: people.length,
        depth: spec.depth,
        braille: spec.braille,
        cx,
        cy,
        r,
        tone: Math.min(
          TONE_COUNT - 1,
          Math.max(
            0,
            Math.round((u + (rand() - 0.5) * 0.1) * (TONE_COUNT - 1)),
          ),
        ),
        level: spec.level,
        hair,
        hairInk:
          spec.braille && hairRoll >= 0.75
            ? "hairBrown"
            : hairRoll < 0.45
              ? "hairDark"
              : hairRoll < 0.75
                ? "hairBrown"
                : hairRoll < 0.85
                  ? "micLight"
                  : "tone",
        prop,
        // The back rows keep still: raised props there read as noise.
        holdsUp:
          spec.depth >= 2 &&
          ((prop === "cam" && rand() < 0.6) ||
            (prop === "phone" && rand() < 0.55)),
        side: rand() < 0.5 ? -1 : 1,
        pan: u * 2 - 1,
        interactive,
        qa: -1,
        outlet: OUTLETS[people.length % OUTLETS.length] ?? "",
        box,
      });
    }
  }
  // Questions run left to right across both interactive rows, so
  // neighbours ask different things and every question sits near the centre.
  people
    .filter((j) => j.interactive)
    .sort((a, b) => a.box.x - b.box.x)
    .forEach((j, n) => {
      j.qa = n % PRESS_QA.length;
      j.outlet =
        OUTLETS[(n * 3 + Math.floor(n / OUTLETS.length)) % OUTLETS.length] ??
        "";
    });
  return people;
}

export const CROWD: readonly Journalist[] = buildCrowd();
export const INTERACTIVE: readonly Journalist[] = CROWD.filter(
  (j) => j.interactive,
);

/** Live inputs for one frame of the crowd. */
export interface CrowdFrame {
  asking: number | null;
  hover: number | null;
  /** Applause: a step counter that flips hands up and down; null = calm. */
  flutter: number | null;
  /** Journalist id → flash age 0..1 (0 = just fired). */
  flashes: ReadonlyMap<number, number>;
}

/** Is this journalist's arm (and prop) up this frame? */
export function armUp(j: Journalist, f: CrowdFrame): boolean {
  if (f.asking === j.id || f.hover === j.id) return true;
  if (f.flutter !== null) return ((j.id * 31 + f.flutter) & 3) !== 0;
  return j.holdsUp;
}

/** Where a journalist's camera flash fires, in the layer's pixels. */
function flashPoint(j: Journalist, up: boolean): [number, number] {
  const { r } = j;
  if (up) return [j.cx + j.side * r * 1.9, j.cy - r * 3.1];
  return [j.cx + j.side * r * 1.35, j.cy - r * 0.6];
}

/** Flash centre in cells (for the burst, which is always block pixels). */
export function flashCell(j: Journalist, up: boolean): [number, number] {
  const [x, y] = flashPoint(j, up);
  const { sx, sy } = scale(j.braille);
  return [x / sx, y / sy];
}

// ---------------------------------------------------------------------------
// drawing

interface Pen {
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number): void;
  rect(x0: number, y0: number, x1: number, y1: number, c: number): void;
  /** Clears an ellipse (a dark gap that separates overlapping people). */
  carve(cx: number, cy: number, rx: number, ry: number): void;
  carveRect(x0: number, y0: number, x1: number, y1: number): void;
}

function pen(raster: Raster, braille: boolean): Pen {
  if (braille) {
    return {
      ellipse: (cx, cy, rx, ry, c) => raster.dotEllipse(cx, cy, rx, ry, c),
      rect: (x0, y0, x1, y1, c) => raster.dotRect(x0, y0, x1, y1, c),
      carve: (cx, cy, rx, ry) => raster.dotEllipse(cx, cy, rx, ry, -1),
      carveRect: (x0, y0, x1, y1) => raster.dotRect(x0, y0, x1, y1, -1),
    };
  }
  return {
    ellipse: (cx, cy, rx, ry, c) => raster.ellipse(cx, cy, rx, ry, c),
    rect: (x0, y0, x1, y1, c) => raster.rect(x0, y0, x1, y1, c),
    carve: (cx, cy, rx, ry) => raster.ellipse(cx, cy, rx, ry, 0),
    carveRect: (x0, y0, x1, y1) => raster.rect(x0, y0, x1, y1, 0),
  };
}

function hairColor(j: Journalist): number {
  if (j.hairInk === "tone") return toneIndex(j.tone, j.level + 1);
  return ink(j.hairInk);
}

/** One journalist, from behind. */
export function drawJournalist(
  raster: Raster,
  j: Journalist,
  f: CrowdFrame,
): void {
  const p = pen(raster, j.braille);
  const { cx, cy, r } = j;
  const asking = f.asking === j.id;
  const hovered = f.hover === j.id;
  const lift = asking || hovered ? 1 : 0;
  const level = Math.max(0, j.level - lift);
  const body = toneIndex(j.tone, level);
  const rim = toneIndex(j.tone, Math.max(0, level - 1));
  const hairC = hairColor(j);
  const up = armUp(j, f);
  // Bodies stop a little below the shoulders: the next row hides the rest,
  // and longer ones would fill the gaps between the people in front.
  const bottom = Math.min(
    STAGE_ROWS * (j.braille ? 4 : 2),
    cy + r * (j.depth === 4 ? 12 : 5.5),
  );
  const shoulderY = cy + r * 1.75;
  const bw = r * 2.35;
  const rx = r;
  const ry = r * 1.15;

  // A dark gap around the figure separates it from the row behind.
  p.carve(cx, shoulderY + r * 0.9, bw + 1, r * 1.3 + 1);
  p.carveRect(cx - bw - 1, shoulderY + r * 0.9, cx + bw + 1, bottom);
  p.carve(cx, cy, rx + 1, ry + 1);

  // Raised arm behind the head's silhouette line.
  const armX = cx + j.side * r * 1.7;
  const handY = cy - r * 2.5;
  if (up && j.prop !== "none") {
    p.carveRect(armX - r * 0.45 - 1, handY, armX + r * 0.45 + 1, shoulderY);
    p.rect(
      armX - r * 0.35,
      handY + r * 0.3,
      armX + r * 0.35,
      shoulderY + r * 0.3,
      body,
    );
  } else if (up) {
    p.rect(
      armX - r * 0.35,
      handY + r * 0.3,
      armX + r * 0.35,
      shoulderY + r * 0.3,
      body,
    );
  }

  // Shoulders and torso.
  p.ellipse(cx, shoulderY + r * 0.9, bw, r * 1.3, body);
  p.rect(cx - bw, shoulderY + r * 0.9, cx + bw, bottom, body);
  if (!j.braille) {
    // Light catches the tops of the shoulders.
    p.ellipse(cx - bw * 0.55, shoulderY + r * 0.55, bw * 0.38, r * 0.32, rim);
    p.ellipse(cx + bw * 0.55, shoulderY + r * 0.55, bw * 0.38, r * 0.32, rim);
    // Collar and neck.
    p.rect(
      cx - r * 0.45,
      cy + ry * 0.7,
      cx + r * 0.45,
      shoulderY + r * 0.3,
      ink("skinShade"),
    );
  }

  // Head (we see the back of it: mostly hair).
  const skin = ink("skin");
  if (j.hair === "bald") {
    p.ellipse(cx, cy, rx, ry, j.braille ? body : ink("skinShade"));
  } else {
    p.ellipse(cx, cy, rx, ry, hairC);
  }
  if (!j.braille && j.hair !== "headphones" && j.hair !== "long") {
    // Ears.
    p.rect(cx - rx - 0.4, cy, cx - rx + 0.6, cy + 1, skin);
    p.rect(cx + rx - 0.6, cy, cx + rx + 0.4, cy + 1, skin);
  }
  switch (j.hair) {
    case "curly":
      for (let a = 0; a < 6; a += 1) {
        const t = Math.PI * (1.05 + (a / 5) * 0.9);
        p.ellipse(
          cx + Math.cos(t) * rx,
          cy + Math.sin(t) * ry,
          r * 0.42,
          r * 0.42,
          hairC,
        );
      }
      break;
    case "long":
      // Hair down to the shoulder blades, tapering to a rounded end.
      p.rect(cx - rx, cy, cx + rx, shoulderY, hairC);
      p.ellipse(cx, shoulderY, rx * 0.85, r * 0.7, hairC);
      break;
    case "bun":
      p.ellipse(cx, cy - ry * 0.95, r * 0.5, r * 0.45, hairC);
      break;
    case "cap": {
      const cap = toneIndex((j.tone + 3) % TONE_COUNT, Math.max(0, level - 1));
      p.ellipse(cx, cy - ry * 0.15, rx * 1.04, ry * 0.9, cap);
      p.rect(cx - rx, cy + ry * 0.2, cx + rx, cy + ry * 0.2 + 1, hairC);
      if (!j.braille)
        p.rect(
          cx - 0.5,
          cy - ry * 0.3,
          cx + 0.5,
          cy + ry * 0.2,
          ink("hairDark"),
        );
      break;
    }
    case "beanie": {
      const hat = toneIndex((j.tone + 2) % TONE_COUNT, level);
      p.ellipse(cx, cy - ry * 0.25, rx * 1.05, ry * 0.85, hat);
      p.ellipse(cx, cy - ry * 1.15, r * 0.4, r * 0.35, ink("plate"));
      break;
    }
    case "headphones":
      if (!j.braille) {
        p.ellipse(cx, cy - ry * 0.05, rx + 0.8, ry + 0.6, ink("micLight"));
        p.ellipse(cx, cy + ry * 0.12, rx, ry, hairC);
        p.rect(
          cx - rx - 1.2,
          cy - 0.5,
          cx - rx + 0.8,
          cy + ry * 0.6,
          ink("micDark"),
        );
        p.rect(
          cx + rx - 0.8,
          cy - 0.5,
          cx + rx + 1.2,
          cy + ry * 0.6,
          ink("micDark"),
        );
      }
      break;
    default:
      break;
  }

  // Props.
  if (up) {
    drawRaised(p, j, armX, handY, asking || hovered);
  } else if (j.prop === "cam" && !j.braille) {
    // Camera held at the eye: its body pokes out beside the head.
    const x = cx + j.side * r * 1.35;
    p.rect(
      x - r * 0.65,
      cy - r * 0.75,
      x + r * 0.65,
      cy + r * 0.35,
      ink("micDark"),
    );
    p.rect(
      x - r * 0.2,
      cy - r * 1.05,
      x + r * 0.35,
      cy - r * 0.7,
      ink("micLight"),
    );
  }
}

function drawRaised(
  p: Pen,
  j: Journalist,
  armX: number,
  handY: number,
  hot: boolean,
): void {
  const { r } = j;
  const skin = ink("skin");
  switch (j.prop) {
    case "cam": {
      // A camera held high over the heads, flash unit on top.
      const w = r * 1.2;
      p.rect(
        armX - w,
        handY - r * 0.5,
        armX + w,
        handY + r * 0.6,
        ink("micDark"),
      );
      p.rect(
        armX - r * 0.3,
        handY - r * 0.9,
        armX + r * 0.3,
        handY - r * 0.5,
        ink("micLight"),
      );
      p.ellipse(armX, handY + r * 0.05, r * 0.36, r * 0.36, ink("micLight"));
      break;
    }
    case "phone": {
      const w = r * 0.5;
      p.rect(
        armX - w - 0.5,
        handY - r * 0.9,
        armX + w + 0.5,
        handY + r * 0.7,
        ink("micDark"),
      );
      p.rect(
        armX - w,
        handY - r * 0.7,
        armX + w,
        handY + r * 0.5,
        hot ? ink("white") : toneIndex(j.tone, 0),
      );
      break;
    }
    case "pad": {
      const w = r * 0.85;
      p.rect(
        armX - w,
        handY - r * 0.7,
        armX + w,
        handY + r * 0.6,
        ink("plate"),
      );
      if (!j.braille) {
        for (let y = handY - r * 0.35; y < handY + r * 0.5; y += 2) {
          p.rect(armX - w + 1, y, armX + w - 1, y + 1, ink("micLight"));
        }
      }
      break;
    }
    default:
      // An open hand.
      p.ellipse(armX, handY + r * 0.1, r * 0.55, r * 0.62, skin);
      if (!j.braille && r > 2.2) {
        p.rect(
          armX - r * 0.55,
          handY - r * 0.55,
          armX + r * 0.55,
          handY - r * 0.2,
          skin,
        );
      }
      break;
  }
}

/** A camera flash: a white star with a warm halo, fading with age 0..1. */
export function drawFlash(
  raster: Raster,
  col: number,
  row: number,
  age: number,
): void {
  const x = col;
  const y = row * 2;
  const big = age < 0.45;
  const white = ink("white");
  const glow = ink("glow");
  const arm = big ? 5 : 2;
  for (let d = -arm; d <= arm; d += 1) {
    const c = Math.abs(d) > arm - 2 ? glow : white;
    raster.pset(x + d, y, c);
    raster.pset(x, y + d * 0.6, c);
  }
  if (big) {
    raster.ellipse(x + 0.5, y + 0.5, 2.2, 1.6, white);
    for (const [dx, dy] of [
      [-2, -2],
      [2, -2],
      [-2, 2],
      [2, 2],
      [-3, -3],
      [3, -3],
      [-3, 3],
      [3, 3],
    ] as const) {
      raster.pset(x + dx, y + dy, glow);
    }
  } else {
    raster.pset(x, y, white);
  }
}

/** The whole press pen, back row first. */
export function drawCrowd(raster: Raster, f: CrowdFrame): void {
  for (const j of CROWD) drawJournalist(raster, j, f);
  for (const [id, age] of f.flashes) {
    const j = CROWD[id];
    if (!j) continue;
    const [fx, fy] = flashCell(j, armUp(j, f));
    drawFlash(raster, fx, fy, age);
  }
}
