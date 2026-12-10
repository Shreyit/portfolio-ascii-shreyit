// Pure maths for the theme dissolve (./transition), kept apart so it can be
// unit tested without a canvas.

/** Density ramp, sparse to solid. */
export const RAMP = " .:-=+*#%@█";
export const RAMP_LAST = RAMP.length - 1;

/** Cell state: ahead of the front (nothing drawn). */
export const AHEAD = -1;
/** Cell state: behind the front (solid fill in phase 1, clear in phase 2). */
export const BEHIND = RAMP.length;

/** Distance from the origin to the farthest viewport corner. */
export function maxRadius(
  ox: number,
  oy: number,
  width: number,
  height: number,
): number {
  const dx = Math.max(ox, width - ox);
  const dy = Math.max(oy, height - oy);
  return Math.hypot(dx, dy);
}

export function easeInOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Front radius for one phase's progress 0..1. It starts a band behind the
 * origin and ends a band past the farthest corner, so both ends are clean:
 * nothing drawn at 0, every cell behind the front at 1.
 */
export function frontRadius(
  progress: number,
  reach: number,
  band: number,
): number {
  return -band + easeInOut(progress) * (reach + 2 * band);
}

/**
 * Where a cell at distance `dist` sits relative to a front at `radius`
 * with a glyph band `band` wide: AHEAD, BEHIND, or a ramp index that
 * thickens from the leading edge (" ") to the trailing edge ("█").
 */
export function cellPhase(dist: number, radius: number, band: number): number {
  if (dist > radius) return AHEAD;
  const depth = radius - dist;
  if (depth >= band) return BEHIND;
  return Math.min(RAMP_LAST, Math.floor((depth / band) * RAMP.length));
}

/** Stable per-cell noise in [0, 1): roughens the front's edge. */
export function cellNoise(col: number, row: number): number {
  let h = (col * 374761393 + row * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Overall timeline: the first half floods the screen with the new theme's
 * background, the theme switches underneath at the midpoint, and the
 * second half clears it from the same origin.
 */
export function timeline(elapsed: number, duration: number) {
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return t < 0.5
    ? { phase: 1 as const, progress: t * 2, done: false }
    : { phase: 2 as const, progress: (t - 0.5) * 2, done: t >= 1 };
}
