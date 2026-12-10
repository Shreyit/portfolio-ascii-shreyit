import type { AsciiGrid } from "@/components/ascii/engine/grid";
import {
  renderBitmap,
  type Bitmap,
  type PaletteLut,
  type RenderMode,
} from "@/components/ascii/engine/image-modes";
import type { AsciiScene } from "@/components/ascii/engine/scene";

/** Order the hero steps through as the visitor scrolls (or clicks). */
export const AVATAR_MODES: readonly RenderMode[] = [
  "blocks",
  "braille",
  "detailed",
  "dots",
  "binary",
];

/** Live inputs, written by the canvas component, read every frame. */
export interface AvatarState {
  /** Pointer across the window, -1 (left) .. 1 (right); null = idle. */
  lookX: number | null;
  /** Scroll progress through the hero, 0..1. */
  scroll: number;
  /** Extra mode steps from clicks. */
  clicks: number;
}

export interface AvatarFrames {
  /** frames[outfit][angle], angles ordered left to right. */
  frames: Bitmap[][];
  lut: PaletteLut;
  aspect: number; // width / height of a frame
}

const WIPE_MS = 650;

/** Mode and outfit for a scroll position plus clicks. */
export function avatarLook(
  scroll: number,
  clicks: number,
  outfits: number,
): { mode: RenderMode; outfit: number } {
  const step = Math.min(AVATAR_MODES.length - 1, Math.floor(scroll * 4.2));
  return {
    mode: AVATAR_MODES[(step + clicks) % AVATAR_MODES.length]!,
    outfit: outfits > 1 && scroll > 0.35 ? 1 : 0,
  };
}

/**
 * The hero avatar: the photo frames drawn in one of several render modes.
 * The head turns toward the pointer (picking among the yaw frames, eased),
 * and any change of mode or outfit sweeps down the figure as a wipe.
 */
export function createAvatarScene(
  state: AvatarState,
  getFrames: () => AvatarFrames | null,
): AsciiScene {
  let yaw = 0;
  let shown = { mode: AVATAR_MODES[0]!, outfit: 0, angle: 2 };
  let prev = shown;
  let wipeStart = -Infinity;
  let drawnKey = "";

  const rect = (grid: AsciiGrid, aspect: number) => {
    // Fit the frame (aspect w/h) in the grid; cells are 0.6 × 1.2 em.
    const rows = grid.rows;
    const cols = Math.min(grid.cols, Math.round((rows * 1.2 * aspect) / 0.6));
    return { x: Math.floor((grid.cols - cols) / 2), y: 0, cols, rows };
  };

  const draw = (grid: AsciiGrid, timeMs: number) => {
    const f = getFrames();
    if (!f) return;
    const r = rect(grid, f.aspect);
    const t = Math.min(1, (timeMs - wipeStart) / WIPE_MS);
    const wipeRow = Math.round(t * r.rows);
    const key = `${shown.mode}${shown.outfit}${shown.angle}${prev.mode}${prev.outfit}${prev.angle}${wipeRow}`;
    if (key === drawnKey) return; // nothing changed: no work
    drawnKey = key;
    grid.clear();
    const paint = (look: typeof shown, rowStart: number, rowEnd: number) => {
      const bmp = f.frames[look.outfit]?.[look.angle];
      if (!bmp) return;
      renderBitmap(grid, bmp, {
        mode: look.mode,
        lut: f.lut,
        ...r,
        rowStart,
        rowEnd,
      });
    };
    // New look above the wipe line, the previous one below it.
    paint(shown, 0, wipeRow);
    paint(prev, wipeRow, r.rows);
  };

  return {
    init(grid) {
      drawnKey = "";
      draw(grid, 0);
    },
    update(grid, timeMs, dtMs) {
      const f = getFrames();
      const angles = f?.frames[0]?.length ?? 5;
      // Ease toward the pointer; drift gently when there is none.
      const target = state.lookX ?? Math.sin(timeMs / 2600) * 0.35;
      yaw += (target - yaw) * Math.min(1, dtMs / 180);
      const angle = Math.round(((yaw + 1) / 2) * (angles - 1));
      const look = avatarLook(
        state.scroll,
        state.clicks,
        f?.frames.length ?? 1,
      );
      if (look.mode !== shown.mode || look.outfit !== shown.outfit) {
        prev = { ...shown, angle };
        shown = { ...look, angle };
        wipeStart = timeMs;
      } else if (angle !== shown.angle) {
        // Turning the head is immediate: it reads as motion, not a wipe.
        shown = { ...shown, angle };
        if (timeMs - wipeStart >= WIPE_MS) prev = shown;
      }
      draw(grid, timeMs);
    },
    staticFrame(grid) {
      drawnKey = "";
      draw(grid, Infinity);
    },
  };
}
