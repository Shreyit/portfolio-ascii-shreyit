// Geometry of the canvas press stage, in character cells. Block pixels are
// half a row tall (two per cell, square); braille dots are 2×4 per cell.

export const STAGE_COLS = 168;
export const STAGE_ROWS = 78;
export const STAGE_CENTER = STAGE_COLS / 2;
/** Columns kept on narrow screens (the stage crops to the centre). */
export const STAGE_NARROW_COLS = 104;

/** The SHREYIT backdrop: 5×7 LED letters, each LED 3×3 block pixels. */
export const WORDMARK_ROW = 1;
export const WORDMARK_LED = 3;

/** The speaker: head-and-shoulders crop of the avatar frame. */
export const AVATAR_COLS = 86;
export const AVATAR_ROWS = 34;
export const AVATAR_X = Math.round(STAGE_CENTER - AVATAR_COLS / 2);
export const AVATAR_Y = 9;
/** Share of the frame's height kept (head, shoulders, phone). */
export const AVATAR_CROP = 0.6;

export const DESK_TOP = 37;
export const DESK_ROWS = 7;
export const DESK_W = 116;
export const DESK_X = Math.round(STAGE_CENTER - DESK_W / 2);

/** First row of the press pen. */
export const CROWD_TOP = DESK_TOP + DESK_ROWS + 1;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
