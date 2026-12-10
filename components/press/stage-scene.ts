// The canvas press stage as an AsciiScene: an LED wordmark backdrop, the
// real avatar (photo frames, head-and-shoulders crop) at a desk of flagged
// mics with an ON AIR light and a level meter, and the press pen in front.
// React writes a small input object; the scene reads it every frame and
// recomposes only when something visible changed (the renderer then paints
// only the cells that differ).
import type { AsciiGrid } from "@/components/ascii/engine/grid";
import {
  renderBitmap,
  type Bitmap,
  type PaletteLut,
} from "@/components/ascii/engine/image-modes";
import type { AsciiScene } from "@/components/ascii/engine/scene";
import {
  CROWD,
  drawCrowd,
  rng,
  type CrowdFrame,
  type Journalist,
} from "./crowd";
import { MIC_LABELS, NAMEPLATE } from "./qa";
import { overlayPixel, Raster } from "./raster";
import {
  AVATAR_COLS,
  AVATAR_ROWS,
  AVATAR_X,
  AVATAR_Y,
  DESK_ROWS,
  DESK_TOP,
  DESK_W,
  DESK_X,
  STAGE_COLS,
  STAGE_ROWS,
  WORDMARK_LED,
  WORDMARK_ROW,
  type Box,
} from "./stage-layout";
import { ink, TONE_COUNT, toneIndex } from "./stage-palette";

export type Feed = "blocks" | "braille";

/** Written by the React stage, read by the scene every frame. */
export interface PressInput {
  reduced: boolean;
  /** Pan (-1..1) of the journalist being answered; null = idle. */
  look: number | null;
  asking: number | null;
  hover: number | null;
  /** Answer typing or voice playing. */
  speaking: boolean;
  /** Bumped on each round of applause. */
  applause: number;
  applauseSeed: number;
  /** Avatar outfit index (kurta 0, scarf 1). */
  outfit: number;
  feed: Feed;
  /** Journalist ids whose cameras should fire; drained by the scene. */
  flashQueue: number[];
}

export function createPressInput(reduced = false): PressInput {
  return {
    reduced,
    look: null,
    asking: null,
    hover: null,
    speaking: false,
    applause: 0,
    applauseSeed: 1,
    outfit: 0,
    feed: "blocks",
    flashQueue: [],
  };
}

/** The avatar frames, cropped, with a lookup into the stage palette. */
export interface StageAvatar {
  /** frames[outfit][angle], angles left → right. */
  frames: Bitmap[][];
  lut: PaletteLut;
}

export interface PressHooks {
  avatar(): StageAvatar | null;
  /** A camera fired on its own (for the shutter sound). */
  onFlash?(j: Journalist): void;
}

export const APPLAUSE_MS = 2600;
const FLASH_MS = 300;
const WIPE_MS = 600;

// ---------------------------------------------------------------------------
// wordmark: 5×7 pixel letters

const FONT: Record<string, readonly string[]> = {
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
};
const WORD = "SHREYIT";
const LETTER_W = 5;
const LED = WORDMARK_LED;
const WORD_COLS = (WORD.length * (LETTER_W + 1) - 1) * LED - 1;
const WORD_X = Math.round((STAGE_COLS - WORD_COLS) / 2);

/** The wordmark's cells (the applause target). */
export const WORDMARK_CELLS: Box = {
  x: WORD_X,
  y: WORDMARK_ROW,
  w: WORD_COLS,
  h: Math.ceil((7 * LED) / 2),
};

/**
 * An LED board: every letter is a 5×7 matrix of square LEDs (2×2 pixels
 * with a 1-pixel gap); unlit LEDs glow faintly, lit ones carry the tone
 * gradient. While applauding, a bright sweep runs across.
 */
function drawWordmark(grid: AsciiGrid, hot: boolean, shine: number | null) {
  const off = ink("deskShadow");
  Array.from(WORD).forEach((letter, li) => {
    const glyph = FONT[letter] ?? [];
    for (let gy = 0; gy < 7; gy += 1) {
      for (let gx = 0; gx < LETTER_W; gx += 1) {
        const on = glyph[gy]?.[gx] === "#";
        const x0 = WORD_X + (li * (LETTER_W + 1) + gx) * LED;
        const y0 = WORDMARK_ROW * 2 + gy * LED;
        const u = (x0 - WORD_X) / WORD_COLS;
        const near = on && shine !== null && Math.abs(x0 - shine) < 5;
        const color = !on
          ? off
          : near
            ? ink("white")
            : toneIndex(u * (TONE_COUNT - 1), hot ? 0 : 1);
        for (let dy = 0; dy < LED - 1; dy += 1) {
          for (let dx = 0; dx < LED - 1; dx += 1) {
            overlayPixel(grid, x0 + dx, y0 + dy, color);
          }
        }
      }
    }
  });
}

// ---------------------------------------------------------------------------
// desk, mics, ON AIR, level meter

const MICS = [
  { dx: -34, top: 30 },
  { dx: -22, top: 28 },
  { dx: -10, top: 31 },
  { dx: 13, top: 30 },
  { dx: 27, top: 28 },
] as const;

function text(
  grid: AsciiGrid,
  x: number,
  y: number,
  s: string,
  color: number,
  bg = 0,
) {
  for (let k = 0; k < s.length; k += 1) {
    const cx = x + k;
    if (cx < 0 || cx >= grid.cols || y < 0 || y >= grid.rows) continue;
    grid.setCode(y * grid.cols + cx, s.charCodeAt(k), color, bg);
  }
}

function fillCells(
  grid: AsciiGrid,
  x0: number,
  y0: number,
  w: number,
  h: number,
  code: number,
  color: number,
  bg = 0,
) {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      if (x < 0 || x >= grid.cols || y < 0 || y >= grid.rows) continue;
      grid.setCode(y * grid.cols + x, code, color, bg);
    }
  }
}

function drawDesk(grid: AsciiGrid) {
  const front = ink("deskFront");
  // Surface lip, front panel, a tone stripe and the skirt's shadow.
  fillCells(grid, DESK_X - 1, DESK_TOP, DESK_W + 2, 1, 0x2584, ink("woodTop"));
  fillCells(grid, DESK_X, DESK_TOP + 1, DESK_W, DESK_ROWS - 2, 32, 0, front);
  for (let x = 0; x < DESK_W; x += 1) {
    const tone = (x / (DESK_W - 1)) * (TONE_COUNT - 1);
    grid.setCode(
      (DESK_TOP + DESK_ROWS - 2) * grid.cols + DESK_X + x,
      0x2584,
      toneIndex(tone, 2),
      front,
    );
  }
  fillCells(
    grid,
    DESK_X,
    DESK_TOP + DESK_ROWS - 1,
    DESK_W,
    1,
    0x2580,
    ink("deskShadow"),
  );
  const plate = ` ${NAMEPLATE} `;
  const px = Math.round(DESK_X + (DESK_W - plate.length) / 2);
  text(grid, px, DESK_TOP + 2, plate, ink("hairDark"), ink("plate"));
  // A water glass on the desk.
  const gx = DESK_X + 12;
  grid.setCode((DESK_TOP - 1) * grid.cols + gx, 0x2590, toneIndex(1, 2), 0);
  grid.setCode((DESK_TOP - 1) * grid.cols + gx + 1, 0x258c, toneIndex(1, 2), 0);
}

function drawMics(grid: AsciiGrid, mid: number) {
  MICS.forEach((m, i) => {
    const x = mid + m.dx;
    const stand = ink("micLight");
    for (let y = m.top + 2; y < DESK_TOP; y += 1) {
      grid.setCode(y * grid.cols + x, 0x2502, stand, 0);
    }
    // Foam head: a pill two cells wide, centred on the stand.
    grid.setCode(m.top * grid.cols + x - 1, 0x2590, ink("micDark"), 0);
    grid.setCode(m.top * grid.cols + x, 0x2588, ink("micDark"), 0);
    grid.setCode(m.top * grid.cols + x + 1, 0x258c, ink("micDark"), 0);
    // Flag cube with the outlet label, in a site tone.
    const label = MIC_LABELS[i] ?? "";
    const tone = (i / (MICS.length - 1)) * (TONE_COUNT - 1);
    text(
      grid,
      x - Math.floor((label.length + 2) / 2),
      m.top + 1,
      ` ${label} `,
      ink("hairDark"),
      toneIndex(tone, 0),
    );
  });
}

const ON_AIR = " ON AIR ";
const ON_AIR_X = DESK_X + 2;
const ON_AIR_Y = 16;

function drawOnAir(grid: AsciiGrid, lit: boolean) {
  const w = ON_AIR.length;
  const frame = ink("micDark");
  fillCells(grid, ON_AIR_X - 1, ON_AIR_Y - 1, w + 2, 1, 0x2584, frame);
  fillCells(grid, ON_AIR_X - 1, ON_AIR_Y + 1, w + 2, 1, 0x2580, frame);
  grid.setCode(ON_AIR_Y * grid.cols + ON_AIR_X - 1, 0x2588, frame, 0);
  grid.setCode(ON_AIR_Y * grid.cols + ON_AIR_X + w, 0x2588, frame, 0);
  text(
    grid,
    ON_AIR_X,
    ON_AIR_Y,
    ON_AIR,
    lit ? ink("white") : ink("micLight"),
    lit ? ink("onAir") : ink("deskFront"),
  );
}

const METER_BARS = 8;
const METER_X = DESK_X + DESK_W - METER_BARS * 2 - 3;
const METER_ROWS = 5;
const METER_TOP = DESK_TOP - METER_ROWS - 1;

/** Bar heights 0..METER_ROWS*2 (half rows) for a time step. */
export function meterLevels(step: number, speaking: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < METER_BARS; i += 1) {
    if (!speaking) {
      out.push(1);
      continue;
    }
    const r = rng(step * 131 + i * 7)();
    // Voice energy sits in the low-mid bars.
    const shape = 1 - Math.abs(i - 2.5) / 7;
    out.push(1 + Math.round(r * shape * (METER_ROWS * 2 - 1)));
  }
  return out;
}

function drawMeter(grid: AsciiGrid, levels: readonly number[]) {
  const w = METER_BARS * 2 + 1;
  const frame = ink("micDark");
  // Monitor body (screen + stand).
  fillCells(grid, METER_X - 1, METER_TOP - 1, w + 2, 1, 0x2584, frame);
  fillCells(
    grid,
    METER_X - 1,
    METER_TOP,
    w + 2,
    METER_ROWS,
    32,
    0,
    ink("deskShadow"),
  );
  for (let y = METER_TOP; y < METER_TOP + METER_ROWS; y += 1) {
    grid.setCode(y * grid.cols + METER_X - 1, 0x2588, frame, 0);
    grid.setCode(y * grid.cols + METER_X + w, 0x2588, frame, 0);
  }
  fillCells(grid, METER_X - 1, METER_TOP + METER_ROWS, w + 2, 1, 0x2580, frame);
  levels.forEach((h, i) => {
    const x = METER_X + 1 + i * 2;
    for (let k = 0; k < h; k += 1) {
      // Bottom-up: half rows from the screen's floor.
      const hy = (METER_TOP + METER_ROWS) * 2 - 1 - k;
      const tone = k < 4 ? 0 : k < 6 ? 4 : 5;
      overlayPixel(grid, x, hy, toneIndex(tone, k === 0 ? 2 : 0));
    }
  });
}

// ---------------------------------------------------------------------------
// confetti

const CONFETTI = 60;

function drawConfetti(grid: AsciiGrid, seed: number, step: number) {
  const rand = rng(seed);
  for (let k = 0; k < CONFETTI; k += 1) {
    const x0 = rand() * STAGE_COLS;
    const y0 = -rand() * 30;
    const tone = Math.floor(rand() * TONE_COUNT);
    const phase = rand() * Math.PI * 2;
    const speed = 0.8 + rand() * 0.7;
    const y = y0 + step * speed;
    if (y < 0 || y >= DESK_TOP * 2) continue;
    const x = x0 + Math.sin(step * 0.35 + phase) * 2;
    overlayPixel(grid, x, y, toneIndex(tone, 0));
  }
}

// ---------------------------------------------------------------------------

export function createPressScene(
  input: PressInput,
  hooks: PressHooks,
): AsciiScene {
  const crowd = new Raster(STAGE_COLS, STAGE_ROWS);
  let yaw = 0;
  let angle = 2;
  let outfit = input.outfit;
  let prevOutfit = input.outfit;
  let wipeStart = -Infinity;
  let applauseSeen = input.applause;
  let applauseStart = -Infinity;
  const flashes = new Map<number, number>(); // id → start time
  let nextAmbient = -1;
  let drawnKey = "";
  const cams = CROWD.filter((j) => j.prop === "cam");

  const compose = (grid: AsciiGrid, timeMs: number, still: boolean) => {
    const reduced = input.reduced || still;
    const applauding = timeMs - applauseStart < APPLAUSE_MS;
    const avatar = hooks.avatar();
    const wipeT = reduced ? 1 : Math.min(1, (timeMs - wipeStart) / WIPE_MS);
    const wipeRow = Math.round(wipeT * AVATAR_ROWS);
    const bob =
      input.speaking && !reduced && Math.sin(timeMs / 210) > 0.62 ? 1 : 0;
    const speakStep = Math.floor(timeMs / 110);
    const levels = reduced
      ? meterLevels(0, input.speaking).map((h) =>
          input.speaking ? Math.max(h, 3) : h,
        )
      : meterLevels(speakStep, input.speaking);
    const onAir = input.speaking ? reduced || timeMs % 900 < 640 : false;
    const flutter = applauding
      ? reduced
        ? 0
        : Math.floor((timeMs - applauseStart) / 150)
      : null;
    const shine =
      applauding && !reduced
        ? ((timeMs - applauseStart) / APPLAUSE_MS) * (WORD_COLS + 24) +
          WORD_X -
          12
        : null;
    const confettiStep =
      applauding && !reduced ? Math.floor((timeMs - applauseStart) / 45) : -1;
    const flashAges = new Map<number, number>();
    for (const [id, at] of flashes) {
      const age = (timeMs - at) / FLASH_MS;
      if (age >= 1) flashes.delete(id);
      else if (age >= 0) flashAges.set(id, Math.floor(age * 3) / 3);
    }

    const key = [
      avatar ? 1 : 0,
      input.feed,
      angle,
      outfit,
      prevOutfit,
      wipeRow,
      bob,
      levels.join(""),
      onAir ? 1 : 0,
      input.asking,
      input.hover,
      flutter,
      shine === null ? "" : Math.round(shine / 2),
      applauding ? 1 : 0,
      confettiStep,
      [...flashAges].join(";"),
    ].join("|");
    if (key === drawnKey) return;
    drawnKey = key;

    grid.clear();
    drawWordmark(grid, applauding, shine);
    drawOnAir(grid, onAir);

    if (avatar) {
      const paint = (o: number, rowStart: number, rowEnd: number) => {
        const bmp = avatar.frames[o]?.[angle];
        if (!bmp) return;
        renderBitmap(grid, bmp, {
          mode: input.feed,
          lut: avatar.lut,
          x: AVATAR_X,
          y: AVATAR_Y - bob,
          cols: AVATAR_COLS,
          rows: AVATAR_ROWS,
          rowStart,
          rowEnd,
          lift: 0.5,
          exposure: input.feed === "braille" ? 0.05 : 0,
        });
      };
      paint(outfit, 0, wipeRow);
      paint(prevOutfit, wipeRow, AVATAR_ROWS);
      if (wipeRow > 0 && wipeRow < AVATAR_ROWS) {
        // The wipe's leading edge: a bright scanline.
        for (let x = 0; x < AVATAR_COLS; x += 3) {
          overlayPixel(
            grid,
            AVATAR_X + x,
            (AVATAR_Y - bob + wipeRow) * 2,
            toneIndex((x / AVATAR_COLS) * (TONE_COUNT - 1), 0),
          );
        }
      }
    }

    drawMeter(grid, levels);
    drawMics(grid, STAGE_COLS / 2);
    drawDesk(grid);

    const frame: CrowdFrame = {
      asking: input.asking,
      hover: input.hover,
      flutter,
      flashes: flashAges,
    };
    crowd.clear();
    drawCrowd(crowd, frame);
    crowd.flush(grid);

    if (confettiStep >= 0) drawConfetti(grid, input.applauseSeed, confettiStep);
  };

  const step = (grid: AsciiGrid, timeMs: number, dtMs: number) => {
    const reduced = input.reduced;
    // Head: ease toward whoever is asking (pick the nearest angle frame).
    const angles = hooks.avatar()?.frames[0]?.length ?? 5;
    const target = input.look ?? (reduced ? 0 : Math.sin(timeMs / 3100) * 0.25);
    yaw = reduced ? target : yaw + (target - yaw) * Math.min(1, dtMs / 160);
    angle = Math.max(
      0,
      Math.min(angles - 1, Math.round(((yaw + 1) / 2) * (angles - 1))),
    );

    if (input.outfit !== outfit) {
      prevOutfit = outfit;
      outfit = input.outfit;
      wipeStart = timeMs;
    } else if (timeMs - wipeStart >= WIPE_MS) {
      prevOutfit = outfit;
    }

    if (input.applause !== applauseSeen) {
      applauseSeen = input.applause;
      applauseStart = timeMs;
    }

    while (input.flashQueue.length) {
      const id = input.flashQueue.shift()!;
      if (!reduced) flashes.set(id, timeMs + flashes.size * 90);
    }
    if (nextAmbient < 0) nextAmbient = timeMs + 2500;
    if (!reduced && timeMs > nextAmbient) {
      const r = rng(Math.floor(timeMs))();
      const j = cams[Math.floor(r * cams.length)];
      if (j) {
        flashes.set(j.id, timeMs);
        hooks.onFlash?.(j);
      }
      nextAmbient = timeMs + 2600 + r * 5200;
    }
    compose(grid, timeMs, false);
  };

  return {
    init(grid) {
      drawnKey = "";
      compose(grid, 0, true);
    },
    update(grid, timeMs, dtMs) {
      step(grid, timeMs, dtMs);
    },
    staticFrame(grid) {
      drawnKey = "";
      compose(grid, 0, true);
    },
  };
}
