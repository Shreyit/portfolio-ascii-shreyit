/** Pointer distance (CSS px) within which characters start scrambling. */
export const SCRAMBLE_RADIUS_PX = 100;

/** Settle time for a character directly under the pointer, in seconds. */
export const SCRAMBLE_MAX_DURATION = 1.2;

/** Settle time for a character at the edge of the radius, in seconds. */
export const SCRAMBLE_MIN_DURATION = 0.6;

/**
 * How long a character should churn before settling back to its real letter:
 * closest to the pointer scrambles longest, fading to the minimum at the
 * edge of the radius. Pure so it can be unit-tested without a browser.
 */
export function scrambleDuration(
  distancePx: number,
  radiusPx = SCRAMBLE_RADIUS_PX,
): number {
  if (!Number.isFinite(distancePx) || radiusPx <= 0) {
    return SCRAMBLE_MIN_DURATION;
  }
  const t = Math.min(1, Math.max(0, distancePx / radiusPx));
  return (
    SCRAMBLE_MAX_DURATION - (SCRAMBLE_MAX_DURATION - SCRAMBLE_MIN_DURATION) * t
  );
}
