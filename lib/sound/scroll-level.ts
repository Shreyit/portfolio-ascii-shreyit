// Music volume from scroll position. Pure, tiny and engine-free so the
// interlude can call it from a scroll listener without loading the engine.

const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0);

/**
 * How centred a band is in the viewport: 1 with its centre on the viewport's
 * centre, falling linearly to 0 as it scrolls fully out of view.
 */
export function bandCentring(
  top: number,
  height: number,
  viewportH: number,
): number {
  const half = 0.5 * (viewportH + height);
  if (!(half > 0)) return 0;
  const offset = Math.abs(top + height / 2 - viewportH / 2);
  return clamp01(1 - offset / half);
}

/** Centring below this is silent: exactly 0 while the band is still in view. */
export const LEVEL_FLOOR = 0.35;
/** Centring above this is full volume. */
export const LEVEL_FULL = 0.8;

/**
 * Music level 0..1 for a band at `top`/`height` (CSS px, from
 * getBoundingClientRect) in a viewport `viewportH` tall: a squared
 * smoothstep of the centring, so it rises steeply as the band arrives,
 * holds while it is on screen and reaches exactly 0 before it leaves.
 */
export function scrollMusicLevel(
  top: number,
  height: number,
  viewportH: number,
): number {
  const v = bandCentring(top, height, viewportH);
  const t = clamp01((v - LEVEL_FLOOR) / (LEVEL_FULL - LEVEL_FLOOR));
  const s = t * t * (3 - 2 * t);
  return s * s;
}
